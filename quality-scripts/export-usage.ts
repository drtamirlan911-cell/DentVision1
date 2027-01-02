import { existsSync, readFileSync, readdirSync, writeFileSync, type Dirent } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import * as ts from 'typescript';

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const SOURCE_EXTENSIONS = new Set(['.ts', '.tsx', '.mts', '.cts', '.js', '.jsx', '.mjs', '.cjs']);
const TEST_FILE = /(?:\.test|\.spec)\.[cm]?[jt]sx?$/i;
const TEST_DIRECTORY = /\/(?:__tests__|test|tests|e2e)\//i;

type UsageStatus =
  | 'HAS_PRODUCTION_REFERENCE'
  | 'TEST_ONLY_REFERENCE'
  | 'REEXPORTED'
  | 'DYNAMIC_MODULE'
  | 'ENTRYPOINT'
  | 'NO_STATIC_REFERENCE';

interface ExportUsageFinding {
  project: 'web' | 'backend';
  file: string;
  name: string;
  declarationKind: string;
  productionReferences: number;
  testReferences: number;
  status: UsageStatus;
}

interface ProjectSummary {
  project: 'web' | 'backend';
  sourceFileCount: number;
  exportedSymbolCount: number;
  productionReferencedCount: number;
  testOnlyCount: number;
  reexportedCount: number;
  dynamicModuleCount: number;
  entrypointCount: number;
  unreferencedCandidateCount: number;
}

export interface ExportUsageReport {
  projects: ProjectSummary[];
  findings: ExportUsageFinding[];
  deletionCandidates: ExportUsageFinding[];
  warnings: string[];
}

interface ProjectConfig {
  project: 'web' | 'backend';
  configPath: string;
  packageJsonPath: string;
  sourceRoot: string;
}

interface ExportSymbolRecord {
  project: 'web' | 'backend';
  file: string;
  name: string;
  symbol: ts.Symbol;
  declarations: ts.Declaration[];
  reexported: boolean;
  dynamicModule: boolean;
  entrypoint: boolean;
  productionReferences: number;
  testReferences: number;
}

function walkFiles(root: string): string[] {
  if (!existsSync(root)) return [];
  const found: string[] = [];
  const entries: Dirent[] = readdirSync(root, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name));
  for (const entry of entries) {
    const fullPath = join(root, entry.name);
    if (entry.isDirectory()) {
      if (entry.name === 'node_modules' || entry.name === 'dist' || entry.name === 'coverage') continue;
      found.push(...walkFiles(fullPath));
      continue;
    }
    if (!entry.isFile()) continue;
    const extension = fullPath.slice(fullPath.lastIndexOf('.')).toLowerCase();
    if (SOURCE_EXTENSIONS.has(extension) && !/\.d\.ts$/i.test(fullPath)) found.push(resolve(fullPath));
  }
  return found;
}

function normalizedPath(path: string): string {
  return resolve(path).replace(/\\/g, '/');
}

function isTestFile(path: string): boolean {
  const normalized = normalizedPath(path);
  return TEST_FILE.test(normalized) || TEST_DIRECTORY.test(normalized);
}

function declarationKind(declaration: ts.Declaration): string {
  if (ts.isFunctionDeclaration(declaration)) return 'function';
  if (ts.isClassDeclaration(declaration)) return 'class';
  if (ts.isInterfaceDeclaration(declaration)) return 'interface';
  if (ts.isTypeAliasDeclaration(declaration)) return 'type';
  if (ts.isEnumDeclaration(declaration)) return 'enum';
  if (ts.isVariableDeclaration(declaration)) return 'variable';
  if (ts.isModuleDeclaration(declaration)) return 'namespace';
  if (ts.isMethodDeclaration(declaration)) return 'method';
  if (ts.isPropertyDeclaration(declaration)) return 'property';
  return ts.SyntaxKind[declaration.kind] || 'declaration';
}

function getTargetSymbol(symbol: ts.Symbol, checker: ts.TypeChecker): ts.Symbol {
  if ((symbol.flags & ts.SymbolFlags.Alias) === 0) return symbol;
  try {
    return checker.getAliasedSymbol(symbol);
  } catch {
    return symbol;
  }
}

function isIdentifierDeclarationName(node: ts.Identifier): boolean {
  const parent = node.parent;
  if (!parent) return false;
  const isNamedDeclaration = ts.isVariableDeclaration(parent)
    || ts.isBindingElement(parent)
    || ts.isFunctionDeclaration(parent)
    || ts.isClassDeclaration(parent)
    || ts.isInterfaceDeclaration(parent)
    || ts.isTypeAliasDeclaration(parent)
    || ts.isEnumDeclaration(parent)
    || ts.isModuleDeclaration(parent)
    || ts.isMethodDeclaration(parent)
    || ts.isPropertyDeclaration(parent)
    || ts.isParameter(parent)
    || ts.isTypeParameterDeclaration(parent);
  return isNamedDeclaration && (parent as ts.NamedDeclaration).name === node;
}

function hasAncestor(node: ts.Node, predicate: (candidate: ts.Node) => boolean): boolean {
  let current: ts.Node | undefined = node.parent;
  while (current) {
    if (predicate(current)) return true;
    current = current.parent;
  }
  return false;
}

function isInside(node: ts.Node, ancestor: ts.Node): boolean {
  let current: ts.Node | undefined = node;
  while (current) {
    if (current === ancestor) return true;
    current = current.parent;
  }
  return false;
}

function isEntrypoint(filePath: string): boolean {
  const base = filePath.slice(filePath.lastIndexOf('/') + 1);
  return /^(index|main|app|server)\.[cm]?[jt]sx?$/i.test(base);
}

/**
 * Files launched from package.json scripts are executable entrypoints even
 * when their basename is not index/main/app/server (for example cron or CLI jobs).
 */
function collectPackageScriptEntrypoints(
  repoRoot: string,
  packageJsonPath: string,
  sourceRoot: string,
): { files: Set<string>; warning: string | null } {
  const packageFile = join(repoRoot, packageJsonPath);
  if (!existsSync(packageFile)) return { files: new Set(), warning: null };

  let scripts: Record<string, unknown>;
  try {
    const packageJson = JSON.parse(readFileSync(packageFile, 'utf8')) as { scripts?: unknown };
    scripts = packageJson.scripts && typeof packageJson.scripts === 'object' && !Array.isArray(packageJson.scripts)
      ? packageJson.scripts as Record<string, unknown>
      : {};
  } catch {
    return { files: new Set(), warning: 'Cannot parse ' + packageJsonPath + '; package-script entrypoints were not included.' };
  }

  const sourcePrefix = normalizedPath(sourceRoot) + '/';
  const files = new Set<string>();
  const sourcePathPattern = /(?:\.\/)?src\/[\w./-]+\.(?:ts|tsx|mts|cts|js|jsx|mjs|cjs)\b/g;
  for (const command of Object.values(scripts)) {
    if (typeof command !== 'string') continue;
    for (const match of command.matchAll(sourcePathPattern)) {
      const target = normalizedPath(resolve(dirname(packageFile), match[0].replace(/^\.\//, '')));
      if (target.startsWith(sourcePrefix) && existsSync(target)) files.add(target);
    }
  }
  return { files, warning: null };
}

function globToRegExp(pattern: string): RegExp {
  let result = '^';
  const normalized = pattern.replace(/\\/g, '/');
  for (let index = 0; index < normalized.length; index += 1) {
    const char = normalized[index];
    if (char === '*' && normalized[index + 1] === '*') {
      if (normalized[index + 2] === '/') {
        result += '(?:.*/)?';
        index += 2;
      } else {
        result += '.*';
        index += 1;
      }
    } else if (char === '*') {
      result += '[^/]*';
    } else if (char === '?') {
      result += '[^/]';
    } else {
      result += char.replace(/[|\\{}()[\]^$+?.]/g, '\\$&');
    }
  }
  return new RegExp(result + '$');
}

function resolveModulePath(
  specifier: string,
  containingFile: string,
  options: ts.CompilerOptions,
): string | null {
  const resolved = ts.resolveModuleName(specifier, containingFile, options, ts.sys).resolvedModule;
  return resolved ? normalizedPath(resolved.resolvedFileName) : null;
}

function collectDynamicModules(
  sourceFiles: ts.SourceFile[],
  projectFiles: string[],
  compilerOptions: ts.CompilerOptions,
): Set<string> {
  const dynamicModules = new Set<string>();
  const normalizedProjectFiles = projectFiles.map(normalizedPath);

  for (const source of sourceFiles) {
    const visit = (node: ts.Node): void => {
      if (ts.isCallExpression(node)) {
        if (node.expression.kind === ts.SyntaxKind.ImportKeyword && node.arguments.length === 1) {
          const arg = node.arguments[0];
          if (ts.isStringLiteral(arg) || ts.isNoSubstitutionTemplateLiteral(arg)) {
            const resolved = resolveModulePath(arg.text, source.fileName, compilerOptions);
            if (resolved) dynamicModules.add(resolved);
          }
        }

        if (ts.isPropertyAccessExpression(node.expression)
          && node.expression.name.text === 'glob'
          && node.expression.expression.getText(source).includes('import.meta')) {
          const patterns = node.arguments.flatMap((arg) => {
            if (ts.isStringLiteral(arg) || ts.isNoSubstitutionTemplateLiteral(arg)) return [arg.text];
            if (ts.isArrayLiteralExpression(arg)) {
              return arg.elements.flatMap((element) =>
                ts.isStringLiteral(element) || ts.isNoSubstitutionTemplateLiteral(element) ? [element.text] : [],
              );
            }
            return [];
          });
          for (const pattern of patterns) {
            const absolutePattern = resolve(dirname(source.fileName), pattern).replace(/\\/g, '/');
            const regex = globToRegExp(absolutePattern);
            for (const candidate of normalizedProjectFiles) {
              if (regex.test(candidate)) dynamicModules.add(candidate);
            }
          }
        }

        if (ts.isIdentifier(node.expression) && node.expression.text === 'require' && node.arguments.length === 1) {
          const arg = node.arguments[0];
          if (ts.isStringLiteral(arg)) {
            const resolved = resolveModulePath(arg.text, source.fileName, compilerOptions);
            if (resolved) dynamicModules.add(resolved);
          }
        }
      }
      ts.forEachChild(node, visit);
    };
    visit(source);
  }
  return dynamicModules;
}

function collectReexportedSymbols(
  sourceFiles: ts.SourceFile[],
  checker: ts.TypeChecker,
  compilerOptions: ts.CompilerOptions,
): Set<ts.Symbol> {
  const reexported = new Set<ts.Symbol>();
  for (const source of sourceFiles) {
    for (const statement of source.statements) {
      if (!ts.isExportDeclaration(statement)) continue;

      if (!statement.moduleSpecifier) {
        // Local barrels with import followed by export expose a public symbol too.
        if (statement.exportClause && ts.isNamedExports(statement.exportClause)) {
          for (const element of statement.exportClause.elements) {
            const localName = element.propertyName || element.name;
            const localSymbol = checker.getSymbolAtLocation(localName);
            if (localSymbol) reexported.add(getTargetSymbol(localSymbol, checker));
          }
        }
        continue;
      }
      if (!ts.isStringLiteral(statement.moduleSpecifier)) continue;

      const targetFile = resolveModulePath(statement.moduleSpecifier.text, source.fileName, compilerOptions);
      if (!targetFile) continue;
      const targetSource = sourceFiles.find((candidate) => normalizedPath(candidate.fileName) === targetFile);
      if (!targetSource?.symbol) continue;

      const exported = checker.getExportsOfModule(targetSource.symbol);
      if (!statement.exportClause) {
        for (const exportSymbol of exported) reexported.add(getTargetSymbol(exportSymbol, checker));
        continue;
      }
      if (ts.isNamedExports(statement.exportClause)) {
        const targetNames = new Set(statement.exportClause.elements.map((element) =>
          (element.propertyName || element.name).text,
        ));
        for (const exportSymbol of exported) {
          if (targetNames.has(exportSymbol.getName())) reexported.add(getTargetSymbol(exportSymbol, checker));
        }
      } else {
        // A namespace re-export exposes the target module's full public surface.
        for (const exportSymbol of exported) reexported.add(getTargetSymbol(exportSymbol, checker));
      }
    }
  }
  return reexported;
}

function analyseProject(
  repoRoot: string,
  config: ProjectConfig,
): { summary: ProjectSummary; findings: ExportUsageFinding[]; warnings: string[] } {
  const configPath = join(repoRoot, config.configPath);
  const sourceRoot = join(repoRoot, config.sourceRoot);
  const readConfig = ts.readConfigFile(configPath, ts.sys.readFile);
  if (readConfig.error) {
    throw new Error('Cannot read ' + config.configPath + ': ' + ts.flattenDiagnosticMessageText(readConfig.error.messageText, '\n'));
  }

  const parsed = ts.parseJsonConfigFileContent(readConfig.config, ts.sys, dirname(configPath), undefined, configPath);
  const projectFiles = walkFiles(sourceRoot);
  const rootNames = [...new Set([...parsed.fileNames, ...projectFiles])].map(normalizedPath);
  const program = ts.createProgram({ rootNames, options: parsed.options });
  const checker = program.getTypeChecker();
  const sourceRootPrefix = normalizedPath(sourceRoot) + '/';
  const sourceFiles = program.getSourceFiles().filter((source) => {
    const path = normalizedPath(source.fileName);
    return path.startsWith(sourceRootPrefix) && !/\.d\.ts$/i.test(path);
  });
  const warnings: string[] = [];
  if (parsed.errors.length) warnings.push(config.project + ': tsconfig parse reported ' + parsed.errors.length + ' diagnostic(s).');

  const packageScriptEntrypoints = collectPackageScriptEntrypoints(repoRoot, config.packageJsonPath, sourceRoot);
  if (packageScriptEntrypoints.warning) warnings.push(config.project + ': ' + packageScriptEntrypoints.warning);
  const dynamicModules = collectDynamicModules(sourceFiles, projectFiles, parsed.options);
  const reexportedSymbols = collectReexportedSymbols(sourceFiles, checker, parsed.options);
  const records = new Map<ts.Symbol, ExportSymbolRecord>();

  for (const source of sourceFiles) {
    if (!source.symbol) continue;
    for (const exportSymbol of checker.getExportsOfModule(source.symbol)) {
      const target = getTargetSymbol(exportSymbol, checker);
      const declarations = (target.getDeclarations() || []).filter(
        (declaration) => normalizedPath(declaration.getSourceFile().fileName) === normalizedPath(source.fileName),
      );
      if (!declarations.length) continue;

      const existing = records.get(target);
      if (existing) {
        if (!existing.name.split(', ').includes(exportSymbol.getName())) existing.name += ', ' + exportSymbol.getName();
        continue;
      }

      records.set(target, {
        project: config.project,
        file: relative(repoRoot, source.fileName).replace(/\\/g, '/'),
        name: exportSymbol.getName(),
        symbol: target,
        declarations,
        reexported: reexportedSymbols.has(target),
        dynamicModule: dynamicModules.has(normalizedPath(source.fileName)),
        entrypoint: isEntrypoint(normalizedPath(source.fileName))
          || packageScriptEntrypoints.files.has(normalizedPath(source.fileName)),
        productionReferences: 0,
        testReferences: 0,
      });
    }
  }

  const bySymbol = new Map<ts.Symbol, ExportSymbolRecord>();
  for (const record of records.values()) bySymbol.set(record.symbol, record);

  for (const source of sourceFiles) {
    const testSource = isTestFile(source.fileName);
    const visit = (node: ts.Node): void => {
      if (ts.isIdentifier(node) && !isIdentifierDeclarationName(node)
        && !hasAncestor(node, (ancestor) => ts.isImportDeclaration(ancestor) || ts.isExportDeclaration(ancestor))) {
        const symbol = checker.getSymbolAtLocation(node);
        if (symbol) {
          const record = bySymbol.get(getTargetSymbol(symbol, checker));
          if (record && !record.declarations.some((declaration) => isInside(node, declaration))) {
            if (testSource) record.testReferences += 1;
            else record.productionReferences += 1;
          }
        }
      }
      ts.forEachChild(node, visit);
    };
    visit(source);
  }

  const findings: ExportUsageFinding[] = [];
  for (const record of records.values()) {
    let status: UsageStatus;
    if (record.productionReferences > 0) status = 'HAS_PRODUCTION_REFERENCE';
    else if (record.reexported) status = 'REEXPORTED';
    else if (record.dynamicModule) status = 'DYNAMIC_MODULE';
    else if (record.entrypoint) status = 'ENTRYPOINT';
    else if (record.testReferences > 0) status = 'TEST_ONLY_REFERENCE';
    else status = 'NO_STATIC_REFERENCE';

    findings.push({
      project: record.project,
      file: record.file,
      name: record.name,
      declarationKind: declarationKind(record.declarations[0]),
      productionReferences: record.productionReferences,
      testReferences: record.testReferences,
      status,
    });
  }

  const summary: ProjectSummary = {
    project: config.project,
    sourceFileCount: sourceFiles.length,
    exportedSymbolCount: findings.length,
    productionReferencedCount: findings.filter((finding) => finding.status === 'HAS_PRODUCTION_REFERENCE').length,
    testOnlyCount: findings.filter((finding) => finding.status === 'TEST_ONLY_REFERENCE').length,
    reexportedCount: findings.filter((finding) => finding.status === 'REEXPORTED').length,
    dynamicModuleCount: findings.filter((finding) => finding.status === 'DYNAMIC_MODULE').length,
    entrypointCount: findings.filter((finding) => finding.status === 'ENTRYPOINT').length,
    unreferencedCandidateCount: findings.filter((finding) => finding.status === 'NO_STATIC_REFERENCE').length,
  };
  return { summary, findings, warnings };
}

export function analyzeExportUsage(repoRoot = REPO_ROOT): ExportUsageReport {
  const configs: ProjectConfig[] = [
    { project: 'web', configPath: 'tsconfig.json', packageJsonPath: 'package.json', sourceRoot: 'src' },
    { project: 'backend', configPath: 'dentvision-backend/tsconfig.json', packageJsonPath: 'dentvision-backend/package.json', sourceRoot: 'dentvision-backend/src' },
  ];
  const results = configs.map((config) => analyseProject(resolve(repoRoot), config));
  const findings = results.flatMap((result) => result.findings)
    .sort((a, b) => (a.project + a.file + a.name).localeCompare(b.project + b.file + b.name));
  const deletionCandidates = findings.filter((finding) => finding.status === 'NO_STATIC_REFERENCE');
  return {
    projects: results.map((result) => result.summary),
    findings,
    deletionCandidates,
    warnings: [...new Set(results.flatMap((result) => result.warnings))].sort(),
  };
}

export function renderExportUsageAudit(report: ExportUsageReport): string {
  const lines = [
    '# DentVision Export Usage Audit',
    '',
    '> Generated from the TypeScript compiler symbol graph. Candidates are review targets, not automatic deletion instructions.',
    '',
    '## Summary',
    '',
    '| Project | Source files | Exported symbols | Production references | Test-only | Re-exported | Dynamic modules | Entrypoints | No static reference |',
    '|---|---:|---:|---:|---:|---:|---:|---:|---:|',
  ];

  for (const project of report.projects) {
    lines.push('| ' + project.project + ' | ' + project.sourceFileCount + ' | ' + project.exportedSymbolCount
      + ' | ' + project.productionReferencedCount + ' | ' + project.testOnlyCount + ' | ' + project.reexportedCount
      + ' | ' + project.dynamicModuleCount + ' | ' + project.entrypointCount + ' | ' + project.unreferencedCandidateCount + ' |');
  }

  lines.push('', '## Exports with no statically detected production reference', '');
  lines.push('These symbols have no production identifier references in the scanned TypeScript project and are not identified as re-exported, dynamically loaded or entrypoint exports. Review them before deletion. Dynamic string lookups, reflection, external package consumers, generated code, framework conventions or unsupported module loading can still use a symbol.', '');
  if (!report.deletionCandidates.length) {
    lines.push('No unreferenced export candidates were detected.', '');
  } else {
    lines.push('| Project | Export | Kind | Source | Test references |');
    lines.push('|---|---|---|---|---:|');
    for (const finding of report.deletionCandidates) {
      lines.push('| ' + finding.project + ' | ' + finding.name.replace(/\|/g, '\\|') + ' | ' + finding.declarationKind
        + ' | ' + finding.file + ' | ' + finding.testReferences + ' |');
    }
  }

  lines.push('', '## Test-only exports', '');
  const testOnly = report.findings.filter((finding) => finding.status === 'TEST_ONLY_REFERENCE');
  if (!testOnly.length) {
    lines.push('No test-only exports were detected.', '');
  } else {
    lines.push('| Project | Export | Source | Test references |');
    lines.push('|---|---|---|---:|');
    for (const finding of testOnly) {
      lines.push('| ' + finding.project + ' | ' + finding.name.replace(/\|/g, '\\|') + ' | ' + finding.file + ' | ' + finding.testReferences + ' |');
    }
  }

  lines.push('', '## Protected export categories', '');
  lines.push('- REEXPORTED: forwarded through a barrel or module re-export; treat as a public module boundary.');
  lines.push('- DYNAMIC_MODULE: the containing file is reached through a literal dynamic import or a recognized import.meta.glob pattern.');
  lines.push('- ENTRYPOINT: the containing file is named index, main, app or server, or is referenced by a package.json script; exports remain protected pending runtime-entrypoint review.');
  lines.push('- TEST_ONLY_REFERENCE: referenced by tests but not by production source; this is not proof that the symbol is dead.');
  lines.push('', '## Analysis boundaries', '');
  lines.push('- The analyzer uses TypeScript symbols, not identifier text matching, so aliases and same-name declarations in separate modules are distinguished.');
  lines.push('- It scans web and backend TS/TSX/JS/JSX source; Kotlin/Java Android code, generated clients and build-time code are not symbol-resolved here.');
  lines.push('- Static identifier references, static module re-exports, literal dynamic imports, recognized import.meta.glob patterns and source files referenced by package.json scripts are considered.');
  lines.push('- String-based dependency injection, reflection, computed dynamic imports, external consumers and framework-specific registration can remain invisible.');
  lines.push('- Do not remove HTTP endpoints, webhooks, payments, OAuth callbacks, public partner APIs, migrations, scheduled jobs or support contracts based solely on this report.');
  lines.push('- The report is a conservative review queue; deletion still requires call-graph, test, runtime-traffic and external-contract checks.');
  lines.push('');
  if (report.warnings.length) {
    lines.push('## Analyzer warnings', '');
    for (const warning of report.warnings) lines.push('- ' + warning);
    lines.push('');
  }
  lines.push('Regenerate with: npx tsx quality-scripts/export-usage.ts');
  lines.push('This file is generated; do not edit it manually.');
  lines.push('');
  return lines.join('\n');
}

export function generateExportUsageAudit(repoRoot = REPO_ROOT): ExportUsageReport {
  const report = analyzeExportUsage(repoRoot);
  writeFileSync(join(resolve(repoRoot), 'docs', 'EXPORT_USAGE_AUDIT.md'), renderExportUsageAudit(report));
  return report;
}

const invokedPath = process.argv[1] ? resolve(process.argv[1]) : '';
if (invokedPath && invokedPath === fileURLToPath(import.meta.url)) {
  const report = generateExportUsageAudit();
  console.log('[export-usage] ' + report.projects.map((project) =>
    project.project + ': ' + project.exportedSymbolCount + ' exports, '
    + project.unreferencedCandidateCount + ' no-reference candidates',
  ).join('; '));
}
