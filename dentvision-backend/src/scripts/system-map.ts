import { existsSync, readFileSync, readdirSync, writeFileSync, type Dirent } from 'node:fs';
import { dirname, extname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import * as ts from 'typescript';
import { ROLE_PERMISSIONS } from '../lib/permissions.js';

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
const ROUTE_METHODS = new Set(['get', 'post', 'put', 'patch', 'delete', 'options', 'head', 'all']);
const SOURCE_EXTENSIONS = new Set(['.ts', '.tsx', '.mts', '.cts', '.js', '.jsx', '.mjs', '.cjs']);
const CLIENT_EXTENSIONS = new Set([...SOURCE_EXTENSIONS, '.kt', '.java']);
const DYNAMIC_SEGMENT = '__system_map_dynamic__';

export interface SystemMapOptions {
  repoRoot: string;
}

export interface RouteOccurrence {
  method: string;
  path: string;
  declaredPath: string;
  file: string;
  router: string;
  mountId: string;
  dynamicPath: boolean;
  clientStatus: 'STATIC_METHOD_MATCH' | 'DYNAMIC_METHOD_MATCH' | 'PATH_METHOD_MISMATCH' | 'NO_CLIENT_CONTRACT_MATCH' | 'DYNAMIC_SERVER_PATH';
  clientMethods: string[];
  clientFiles: string[];
  clientLocations: string[];
}

export interface SystemMapReport {
  mountedRouterCount: number;
  uniqueRouteDeclarationCount: number;
  mountedRouteOccurrenceCount: number;
  clientContractCount: number;
  clientSourceFileCount: number;
  staticClientMatchCount: number;
  possibleClientMatchCount: number;
  pathMethodMismatchCount: number;
  noClientContractMatchCount: number;
  dynamicServerRouteCount: number;
  prismaModelCount: number;
  compiledRoleKeyCount: number;
  compiledRoleKeys: string[];
  routers: Array<{
    prefix: string;
    router: string;
    file: string;
    routeOccurrences: number;
    staticMatches: number;
    possibleMatches: number;
    methodMismatches: number;
    noStaticMatches: number;
  }>;
  routesWithoutClientContractMatch: RouteOccurrence[];
  routesWithMethodMismatch: RouteOccurrence[];
  unmountedRouterCandidates: Array<{ file: string; router: string; declaredRoutes: number }>;
  jobs: Array<{
    file: string;
    importedBy: string[];
    startedByServerEntrypoint: boolean;
    status: 'STARTED_FROM_SERVER_ENTRYPOINT' | 'IMPORTED_BUT_NOT_STARTED_HERE' | 'NO_STATIC_IMPORT_CANDIDATE';
  }>;
  analysisWarnings: string[];
}

interface RouterReference {
  filePath: string;
  routerName: string;
}

interface ImportBinding {
  filePath: string;
  exportName: string;
}

interface RouteDeclaration {
  method: string;
  path: string;
  dynamicPath: boolean;
}

interface NestedRouterMount {
  prefix: string;
  dynamicPrefix: boolean;
  router: RouterReference;
}

interface ClientReference {
  path: string;
  method: string;
  file: string;
  line: number;
  dynamic: boolean;
}


interface SourceInfo {
  relativePath: string;
  sourceFile: ts.SourceFile;
}

function walkFiles(root: string, filter: (filePath: string) => boolean): string[] {
  if (!existsSync(root)) return [];
  const result: string[] = [];
  const entries: Dirent[] = readdirSync(root, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name));
  for (const entry of entries) {
    const fullPath = join(root, entry.name);
    if (entry.isDirectory()) {
      if (['node_modules', 'dist', '.git', 'coverage', 'test-results', 'playwright-report'].includes(entry.name)) continue;
      result.push(...walkFiles(fullPath, filter));
    } else if (entry.isFile() && filter(fullPath)) {
      result.push(fullPath);
    }
  }
  return result;
}

function isProductionSourceFile(filePath: string): boolean {
  const normalized = filePath.replace(/\\/g, '/');
  const extension = normalized.slice(normalized.lastIndexOf('.')).toLowerCase();
  if (!SOURCE_EXTENSIONS.has(extension)) return false;
  if (/(^|\/)(__tests__|tests?)(\/|$)/i.test(normalized)) return false;
  if (/\.(test|spec)\.[cm]?[jt]sx?$/i.test(normalized)) return false;
  if (/\.d\.[cm]?ts$/i.test(normalized)) return false;
  return true;
}

function isRouterFactoryCall(node: ts.Expression | undefined): boolean {
  if (!node || !ts.isCallExpression(node)) return false;
  const expression = node.expression;
  return (ts.isIdentifier(expression) && expression.text === 'Router')
    || (ts.isPropertyAccessExpression(expression) && expression.name.text === 'Router');
}

function collectPathValues(expression: ts.Expression | undefined): Array<{ path: string; dynamic: boolean }> {
  if (!expression) return [{ path: '<dynamic>', dynamic: true }];
  if (ts.isStringLiteral(expression) || ts.isNoSubstitutionTemplateLiteral(expression)) {
    return [{ path: expression.text, dynamic: false }];
  }
  if (ts.isArrayLiteralExpression(expression)) {
    return expression.elements.flatMap((element) => collectPathValues(element as ts.Expression));
  }
  if (ts.isTemplateExpression(expression)) {
    let path = expression.head.text;
    for (const span of expression.templateSpans) path += DYNAMIC_SEGMENT + span.literal.text;
    return [{ path, dynamic: true }];
  }
  return [{ path: '<dynamic>', dynamic: true }];
}

function normalizePath(path: string): string {
  const withoutQuery = path.split(/[?#]/, 1)[0] || '/';
  if (withoutQuery === '/') return '/';
  return '/' + withoutQuery.split('/').filter(Boolean).join('/');
}

function joinRoutePaths(prefix: string, path: string): string {
  const cleanPrefix = normalizePath(prefix);
  const cleanPath = normalizePath(path);
  if (cleanPrefix === '/') return cleanPath;
  if (cleanPath === '/') return cleanPrefix;
  return normalizePath(cleanPrefix + '/' + cleanPath);
}

function routeBaseFromExpression(expression: ts.Expression): { routerName: string; path: ts.Expression } | null {
  let current: ts.Expression = expression;
  while (ts.isCallExpression(current) && ts.isPropertyAccessExpression(current.expression)) {
    const property = current.expression;
    if (property.name.text === 'route' && ts.isIdentifier(property.expression)) {
      return { routerName: property.expression.text, path: current.arguments[0] };
    }
    current = property.expression;
  }
  return null;
}

function getRouteDeclarations(sourceFile: ts.SourceFile, routerName: string): RouteDeclaration[] {
  const declarations: RouteDeclaration[] = [];
  const visit = (node: ts.Node): void => {
    if (ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression)) {
      const method = node.expression.name.text.toLowerCase();
      if (ROUTE_METHODS.has(method.toLowerCase())) {
        const receiver = node.expression.expression;
        let pathExpression: ts.Expression | undefined;
        if (ts.isIdentifier(receiver) && receiver.text === routerName) {
          pathExpression = node.arguments[0];
        } else {
          const routeBase = routeBaseFromExpression(receiver);
          if (routeBase && routeBase.routerName === routerName) pathExpression = routeBase.path;
        }
        if (pathExpression) {
          for (const candidate of collectPathValues(pathExpression)) {
            declarations.push({
              method: method.toUpperCase(),
              path: normalizePath(candidate.path),
              dynamicPath: candidate.dynamic,
            });
          }
        }
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(sourceFile);
  return declarations;
}

class SourceRegistry {
  private readonly cache = new Map<string, SourceInfo>();
  private readonly importCache = new Map<string, Map<string, ImportBinding>>();
  private readonly sourceFiles: string[];
  private readonly compilerOptions: ts.CompilerOptions;

  constructor(private readonly repoRoot: string, backendSrc: string) {
    this.sourceFiles = walkFiles(backendSrc, isProductionSourceFile);
    const configPath = join(dirname(backendSrc), 'tsconfig.json');
    const config = existsSync(configPath) ? ts.readConfigFile(configPath, ts.sys.readFile) : null;
    this.compilerOptions = config && !config.error
      ? ts.parseJsonConfigFileContent(config.config, ts.sys, dirname(configPath), undefined, configPath).options
      : { moduleResolution: ts.ModuleResolutionKind.NodeNext };
  }

  allSourceFiles(): string[] {
    return [...this.sourceFiles];
  }

  relativePath(filePath: string): string {
    return relative(this.repoRoot, filePath).replace(/\\/g, '/');
  }

  load(filePath: string): SourceInfo {
    const absolutePath = resolve(filePath);
    const cached = this.cache.get(absolutePath);
    if (cached) return cached;
    const text = readFileSync(absolutePath, 'utf8');
    const sourceFile = ts.createSourceFile(
      absolutePath,
      text,
      ts.ScriptTarget.Latest,
      true,
      absolutePath.endsWith('.tsx') || absolutePath.endsWith('.jsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS,
    );
    const info = {
      relativePath: this.relativePath(absolutePath),
      sourceFile,
    };
    this.cache.set(absolutePath, info);
    return info;
  }

  resolveModule(fromFile: string, specifier: string): string | null {
    const absoluteFromFile = resolve(fromFile);
    if (specifier.startsWith('.')) {
      const base = resolve(dirname(absoluteFromFile), specifier);
      const extension = extname(base);
      const candidates: string[] = [];
      if (['.js', '.jsx', '.mjs', '.cjs'].includes(extension)) {
        const stem = base.slice(0, -extension.length);
        candidates.push(stem + '.ts', stem + '.tsx', stem + '.mts', stem + '.cts', stem + extension);
      } else if (extension) {
        candidates.push(base);
      } else {
        for (const ext of ['.ts', '.tsx', '.mts', '.cts', '.js', '.jsx', '.mjs', '.cjs']) candidates.push(base + ext);
        for (const ext of ['.ts', '.tsx', '.js', '.jsx']) candidates.push(join(base, 'index' + ext));
      }
      const localMatch = candidates.find((candidate) => existsSync(candidate) && isProductionSourceFile(candidate));
      if (localMatch) return resolve(localMatch);
    }
    const resolved = ts.resolveModuleName(specifier, absoluteFromFile, this.compilerOptions, ts.sys).resolvedModule;
    if (!resolved) return null;
    const resolvedPath = resolve(resolved.resolvedFileName);
    return existsSync(resolvedPath) && isProductionSourceFile(resolvedPath) ? resolvedPath : null;
  }

  private importsFrom(filePath: string): Map<string, ImportBinding> {
    const absolutePath = resolve(filePath);
    const cached = this.importCache.get(absolutePath);
    if (cached) return cached;
    const bindings = new Map<string, ImportBinding>();
    const source = this.load(absolutePath).sourceFile;
    for (const statement of source.statements) {
      if (!ts.isImportDeclaration(statement) || !ts.isStringLiteral(statement.moduleSpecifier)
        || !statement.importClause || statement.importClause.isTypeOnly) continue;
      const target = this.resolveModule(absolutePath, statement.moduleSpecifier.text);
      if (!target || !statement.importClause) continue;
      if (statement.importClause.name) {
        bindings.set(statement.importClause.name.text, { filePath: target, exportName: 'default' });
      }
      const namedBindings = statement.importClause.namedBindings;
      if (namedBindings && ts.isNamespaceImport(namedBindings)) {
        bindings.set(namedBindings.name.text, { filePath: target, exportName: '*' });
      } else if (namedBindings && ts.isNamedImports(namedBindings)) {
        for (const element of namedBindings.elements) {
          if (element.isTypeOnly) continue;
          bindings.set(element.name.text, {
            filePath: target,
            exportName: element.propertyName ? element.propertyName.text : element.name.text,
          });
        }
      }
    }
    this.importCache.set(absolutePath, bindings);
    return bindings;
  }

  importedBindings(filePath: string): Map<string, ImportBinding> {
    return this.importsFrom(filePath);
  }

  resolveLocalRouter(filePath: string, localName: string, visited = new Set<string>()): RouterReference | null {
    const absolutePath = resolve(filePath);
    const key = 'local:' + absolutePath + ':' + localName;
    if (visited.has(key)) return null;
    visited.add(key);
    const source = this.load(absolutePath).sourceFile;

    for (const statement of source.statements) {
      if (!ts.isVariableStatement(statement)) continue;
      for (const declaration of statement.declarationList.declarations) {
        if (!ts.isIdentifier(declaration.name) || declaration.name.text !== localName) continue;
        if (isRouterFactoryCall(declaration.initializer)) {
          return { filePath: absolutePath, routerName: localName };
        }
        if (declaration.initializer && ts.isIdentifier(declaration.initializer)) {
          const alias = this.resolveLocalRouter(absolutePath, declaration.initializer.text, visited);
          if (alias) return alias;
        }
      }
    }

    const imported = this.importsFrom(absolutePath).get(localName);
    if (imported && imported.exportName !== '*') {
      return this.resolveExportedRouter(imported.filePath, imported.exportName, visited);
    }
    return null;
  }

  resolveRouterExpression(filePath: string, expression: ts.Expression, visited = new Set<string>()): RouterReference | null {
    if (ts.isIdentifier(expression)) return this.resolveLocalRouter(filePath, expression.text, visited);
    if (ts.isPropertyAccessExpression(expression) && ts.isIdentifier(expression.expression)) {
      const namespace = this.importsFrom(resolve(filePath)).get(expression.expression.text);
      if (namespace?.exportName === '*') {
        return this.resolveExportedRouter(namespace.filePath, expression.name.text, visited);
      }
    }
    return null;
  }

  resolveExportedRouter(filePath: string, exportName: string, visited = new Set<string>()): RouterReference | null {
    const absolutePath = resolve(filePath);
    const key = 'export:' + absolutePath + ':' + exportName;
    if (visited.has(key)) return null;
    visited.add(key);
    const source = this.load(absolutePath).sourceFile;

    for (const statement of source.statements) {
      if (ts.isVariableStatement(statement) && statement.modifiers?.some((modifier) => modifier.kind === ts.SyntaxKind.ExportKeyword)) {
        for (const declaration of statement.declarationList.declarations) {
          if (ts.isIdentifier(declaration.name) && declaration.name.text === exportName) {
            const resolved = this.resolveLocalRouter(absolutePath, exportName, visited);
            if (resolved) return resolved;
          }
        }
      }

      if (ts.isExportAssignment(statement) && exportName === 'default' && ts.isIdentifier(statement.expression)) {
        const resolved = this.resolveLocalRouter(absolutePath, statement.expression.text, visited);
        if (resolved) return resolved;
      }

      if (!ts.isExportDeclaration(statement) || statement.isTypeOnly) continue;
      const modulePath = statement.moduleSpecifier && ts.isStringLiteral(statement.moduleSpecifier)
        ? this.resolveModule(absolutePath, statement.moduleSpecifier.text)
        : null;

      if (statement.exportClause && ts.isNamedExports(statement.exportClause)) {
        for (const element of statement.exportClause.elements) {
          if (element.isTypeOnly || element.name.text !== exportName) continue;
          const sourceName = element.propertyName ? element.propertyName.text : element.name.text;
          const resolved = modulePath
            ? this.resolveExportedRouter(modulePath, sourceName, visited)
            : this.resolveLocalRouter(absolutePath, sourceName, visited);
          if (resolved) return resolved;
        }
      } else if (modulePath) {
        const resolved = this.resolveExportedRouter(modulePath, exportName, visited);
        if (resolved) return resolved;
      }
    }
    return null;
  }

  routerNames(filePath: string): string[] {
    const source = this.load(filePath).sourceFile;
    const names: string[] = [];
    for (const statement of source.statements) {
      if (!ts.isVariableStatement(statement)) continue;
      for (const declaration of statement.declarationList.declarations) {
        if (ts.isIdentifier(declaration.name) && isRouterFactoryCall(declaration.initializer)) names.push(declaration.name.text);
      }
    }
    return names;
  }

  nestedMounts(filePath: string, routerName: string): NestedRouterMount[] {
    const absolutePath = resolve(filePath);
    const source = this.load(absolutePath).sourceFile;
    const mounts: NestedRouterMount[] = [];
    const visit = (node: ts.Node): void => {
      if (ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression)
        && node.expression.name.text === 'use'
        && ts.isIdentifier(node.expression.expression)
        && node.expression.expression.text === routerName) {
        const first = node.arguments[0];
        const pathValues = first ? collectMountPathValues(first, source) : null;
        const prefixes = pathValues || [{ path: '/', dynamic: false }];
        const childArguments = pathValues ? node.arguments.slice(1) : node.arguments;
        for (const argument of childArguments) {
          const child = this.resolveRouterExpression(absolutePath, argument);
          if (!child) continue;
          for (const prefix of prefixes) {
            mounts.push({ prefix: normalizePath(prefix.path), dynamicPrefix: prefix.dynamic, router: child });
          }
        }
      }
      ts.forEachChild(node, visit);
    };
    visit(source);
    return mounts;
  }

  moduleReferences(filePath: string): string[] {
    const absolutePath = resolve(filePath);
    const source = this.load(absolutePath).sourceFile;
    const references: string[] = [];
    const add = (specifier: ts.Expression | undefined) => {
      if (!specifier || !ts.isStringLiteral(specifier)) return;
      const resolved = this.resolveModule(absolutePath, specifier.text);
      if (resolved) references.push(resolved);
    };
    const visit = (node: ts.Node): void => {
      if (ts.isImportDeclaration(node)) {
        const clause = node.importClause;
        const hasRuntimeBinding = !clause || (!clause.isTypeOnly && (
          Boolean(clause.name)
          || !clause.namedBindings
          || ts.isNamespaceImport(clause.namedBindings)
          || (ts.isNamedImports(clause.namedBindings) && clause.namedBindings.elements.some((element) => !element.isTypeOnly))
        ));
        if (hasRuntimeBinding) add(node.moduleSpecifier);
      }
      if (ts.isExportDeclaration(node) && !node.isTypeOnly) add(node.moduleSpecifier);
      if (ts.isCallExpression(node) && node.expression.kind === ts.SyntaxKind.ImportKeyword) add(node.arguments[0]);
      if (ts.isCallExpression(node) && ts.isIdentifier(node.expression) && node.expression.text === 'require') add(node.arguments[0]);
      ts.forEachChild(node, visit);
    };
    visit(source);
    return references;
  }
}

function collectMountPathValues(
  expression: ts.Expression,
  sourceFile: ts.SourceFile,
  visited = new Set<string>(),
): Array<{ path: string; dynamic: boolean }> | null {
  if (ts.isParenthesizedExpression(expression) || ts.isAsExpression(expression)
    || ts.isTypeAssertionExpression(expression) || ts.isNonNullExpression(expression)) {
    return collectMountPathValues(expression.expression, sourceFile, visited);
  }
  if (ts.isStringLiteral(expression) || ts.isNoSubstitutionTemplateLiteral(expression)
    || ts.isTemplateExpression(expression) || ts.isArrayLiteralExpression(expression)) {
    return collectPathValues(expression);
  }
  if (ts.isIdentifier(expression)) {
    if (visited.has(expression.text)) return [{ path: DYNAMIC_SEGMENT, dynamic: true }];
    visited.add(expression.text);
    for (const statement of sourceFile.statements) {
      if (!ts.isVariableStatement(statement)) continue;
      for (const declaration of statement.declarationList.declarations) {
        if (!ts.isIdentifier(declaration.name) || declaration.name.text !== expression.text || !declaration.initializer) continue;
        const resolved = collectMountPathValues(declaration.initializer, sourceFile, visited);
        if (resolved) return resolved;
        if (declaration.type && declaration.type.kind === ts.SyntaxKind.StringKeyword) {
          return [{ path: DYNAMIC_SEGMENT, dynamic: true }];
        }
        return null;
      }
    }
  }
  return null;
}

function parseAppMounts(registry: SourceRegistry, appFile: string): Array<{ prefix: string; dynamicPrefix: boolean; router: RouterReference }> {
  const source = registry.load(appFile).sourceFile;
  const mounts: Array<{ prefix: string; dynamicPrefix: boolean; router: RouterReference }> = [];
  const visit = (node: ts.Node): void => {
    if (ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression)
      && node.expression.name.text === 'use'
      && ts.isIdentifier(node.expression.expression)
      && node.expression.expression.text === 'app') {
      const first = node.arguments[0];
      const pathValues = first ? collectMountPathValues(first, source) : null;
      const prefixes = pathValues || [{ path: '/', dynamic: false }];
      const routerArguments = pathValues ? node.arguments.slice(1) : node.arguments;
      for (const argument of routerArguments) {
        const router = registry.resolveRouterExpression(appFile, argument);
        if (!router) continue;
        for (const prefix of prefixes) {
          mounts.push({ prefix: normalizePath(prefix.path), dynamicPrefix: prefix.dynamic, router });
        }
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return mounts;
}

function parseInlineAppRoutes(appFile: string, registry: SourceRegistry): RouteDeclaration[] {
  const source = registry.load(appFile).sourceFile;
  const declarations: RouteDeclaration[] = [];
  const visit = (node: ts.Node): void => {
    if (ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression)
      && ts.isIdentifier(node.expression.expression)
      && node.expression.expression.text === 'app'
      && ROUTE_METHODS.has(node.expression.name.text.toLowerCase())) {
      for (const candidate of collectPathValues(node.arguments[0])) {
        declarations.push({
          method: node.expression.name.text.toUpperCase(),
          path: normalizePath(candidate.path),
          dynamicPath: candidate.dynamic,
        });
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return declarations;
}

function collectMountedRoutes(
  registry: SourceRegistry,
  router: RouterReference,
  prefix: string,
  prefixDynamic: boolean,
  mountId: string,
  visited: Set<string>,
  warnings: string[],
  reachableRouters: Set<string>,
): RouteOccurrence[] {
  const key = resolve(router.filePath) + '#' + router.routerName;
  if (visited.has(key)) {
    warnings.push('Nested router cycle detected at ' + registry.relativePath(router.filePath) + ' (' + router.routerName + ').');
    return [];
  }
  visited.add(key);
  reachableRouters.add(key);
  const source = registry.load(router.filePath);
  const file = source.relativePath;
  const routes: RouteOccurrence[] = getRouteDeclarations(source.sourceFile, router.routerName).map((route) => ({
    method: route.method,
    path: route.dynamicPath || prefixDynamic ? '<dynamic>' : joinRoutePaths(prefix, route.path),
    declaredPath: route.path,
    file,
    router: router.routerName,
    mountId,
    dynamicPath: route.dynamicPath || prefixDynamic,
    clientStatus: 'NO_CLIENT_CONTRACT_MATCH' as const,
    clientMethods: [],
    clientFiles: [],
    clientLocations: [],
  }));

  for (const nested of registry.nestedMounts(router.filePath, router.routerName)) {
    if (nested.dynamicPrefix) {
      warnings.push('Dynamic nested router mount in ' + file + ' (' + router.routerName + '); child route paths are marked dynamic.');
    }
    routes.push(...collectMountedRoutes(
      registry,
      nested.router,
      joinRoutePaths(prefix, nested.prefix),
      prefixDynamic || nested.dynamicPrefix,
      mountId,
      new Set(visited),
      warnings,
      reachableRouters,
    ));
  }
  return routes;
}

function normalizeClientPath(value: string): string | null {
  // Query and fragment values are not path segments. A query suffix must never
  // be mistaken for a route parameter such as /:id.
  const queryOrFragment = value.search(/[?#]/);
  const pathOnly = queryOrFragment >= 0 ? value.slice(0, queryOrFragment) : value;
  const apiIndex = pathOnly.indexOf('/api');
  const candidate = apiIndex >= 0 ? pathOnly.slice(apiIndex) : pathOnly;
  const normalized = normalizePath(candidate);
  return normalized === '/api' || normalized.startsWith('/api/') ? normalized : null;
}

function findVisibleVariableInitializer(
  name: string,
  usage: ts.Identifier,
  sourceFile: ts.SourceFile,
): ts.Expression | undefined {
  const usagePosition = usage.getStart(sourceFile);
  let scope: ts.Node | undefined = usage.parent;

  while (scope) {
    if (ts.isBlock(scope) || ts.isSourceFile(scope) || ts.isModuleBlock(scope)) {
      for (let index = scope.statements.length - 1; index >= 0; index -= 1) {
        const statement = scope.statements[index];
        if (statement.getStart(sourceFile) >= usagePosition) continue;
        if (!ts.isVariableStatement(statement)) continue;

        for (let declarationIndex = statement.declarationList.declarations.length - 1; declarationIndex >= 0; declarationIndex -= 1) {
          const declaration = statement.declarationList.declarations[declarationIndex];
          if (!ts.isIdentifier(declaration.name) || declaration.name.text !== name || !declaration.initializer) continue;
          if (declaration.getStart(sourceFile) >= usagePosition) continue;
          return declaration.initializer;
        }
      }
    }

    if (scope === sourceFile) break;
    scope = scope.parent;
  }

  return undefined;
}

function resolveClientPathValues(
  expression: ts.Expression | undefined,
  sourceFile: ts.SourceFile,
  depth = 0,
): Array<{ path: string; dynamic: boolean }> {
  if (!expression || depth > 8) return [{ path: DYNAMIC_SEGMENT, dynamic: true }];
  if (ts.isParenthesizedExpression(expression) || ts.isAsExpression(expression)
    || ts.isTypeAssertionExpression(expression) || ts.isNonNullExpression(expression)) {
    return resolveClientPathValues(expression.expression, sourceFile, depth + 1);
  }
  if (ts.isStringLiteral(expression) || ts.isNoSubstitutionTemplateLiteral(expression)) {
    return [{ path: expression.text, dynamic: false }];
  }
  if (ts.isTemplateExpression(expression)) {
    let paths = [{ path: expression.head.text, dynamic: false }];
    for (const span of expression.templateSpans) {
      const expressionText = span.expression.getText(sourceFile);
      const inner = resolveClientPathValues(span.expression, sourceFile, depth + 1);
      const queryExpansion = paths.every((candidate) => candidate.path.includes('?'))
        || expressionText.includes("'?'")
        || expressionText.includes('"?"')
        || (inner.length > 0 && inner.every((candidate) => candidate.path === '' || candidate.path.startsWith('?')));

      paths = paths.flatMap((current) => inner.map((candidate) => ({
        path: current.path + (queryExpansion ? candidate.path : (candidate.path || DYNAMIC_SEGMENT)) + span.literal.text,
        dynamic: current.dynamic || (!queryExpansion && candidate.dynamic),
      })));
    }
    return paths;
  }
  if (ts.isBinaryExpression(expression) && expression.operatorToken.kind === ts.SyntaxKind.PlusToken) {
    const left = resolveClientPathValues(expression.left, sourceFile, depth + 1);
    const right = resolveClientPathValues(expression.right, sourceFile, depth + 1);
    return left.flatMap((a) => right.map((b) => ({
      path: a.path + b.path,
      dynamic: a.dynamic || b.dynamic,
    })));
  }
  if (ts.isConditionalExpression(expression)) {
    return [
      ...resolveClientPathValues(expression.whenTrue, sourceFile, depth + 1),
      ...resolveClientPathValues(expression.whenFalse, sourceFile, depth + 1),
    ];
  }
  if (ts.isIdentifier(expression)) {
    const initializer = findVisibleVariableInitializer(expression.text, expression, sourceFile);
    if (initializer) {
      return resolveClientPathValues(initializer, sourceFile, depth + 1)
        .map((candidate) => ({ ...candidate, dynamic: true }));
    }
  }
  return [{ path: DYNAMIC_SEGMENT, dynamic: true }];
}

function requestMethodFromOptions(
  expression: ts.Expression | undefined,
  defaultMethod = 'GET',
): string {
  if (!expression) return defaultMethod;
  if (!ts.isObjectLiteralExpression(expression)) return 'UNKNOWN';
  let found: string | null = null;
  for (const property of expression.properties) {
    if (ts.isSpreadAssignment(property)) return 'UNKNOWN';
    if (!ts.isPropertyAssignment(property)) continue;
    const name = property.name;
    const key = ts.isIdentifier(name) || ts.isStringLiteral(name) ? name.text : '';
    if (key !== 'method') continue;
    const value = property.initializer;
    if (ts.isStringLiteral(value) || ts.isNoSubstitutionTemplateLiteral(value)) {
      found = value.text.toUpperCase();
    } else {
      return 'UNKNOWN';
    }
  }
  return found || defaultMethod;
}

function findLocalApiBase(sourceFile: ts.SourceFile): string | null {
  let base: string | null = null;
  for (const statement of sourceFile.statements) {
    if (!ts.isVariableStatement(statement)) continue;
    for (const declaration of statement.declarationList.declarations) {
      if (!ts.isIdentifier(declaration.name) || declaration.name.text !== 'BASE' || !declaration.initializer) continue;
      for (const candidate of resolveClientPathValues(declaration.initializer, sourceFile)) {
        const path = normalizeClientPath(candidate.path);
        if (path) {
          base = path;
          break;
        }
      }
    }
  }
  if (!base) return null;
  const text = sourceFile.getText();
  // Only treat BASE as an API prefix when a local fetch helper actually interpolates it.
  const helperUsesBase = /\$\{\s*BASE\s*\}/.test(text) && /fetch\s*\(/.test(text);
  return helperUsesBase ? base : null;
}

function combineClientBase(base: string | null, path: string): string | null {
  const direct = normalizeClientPath(path);
  if (direct) return direct;
  if (!base) return null;
  const normalizedRelative = normalizePath(path);
  return normalizeClientPath(base + (normalizedRelative === '/' ? '' : normalizedRelative));
}

function collectClientReferences(repoRoot: string): ClientReference[] {
  const roots = [join(repoRoot, 'src'), join(repoRoot, 'android', 'app', 'src', 'main')];
  const files = roots.flatMap((root) => walkFiles(root, (filePath) => {
    const extension = filePath.slice(filePath.lastIndexOf('.')).toLowerCase();
    return CLIENT_EXTENSIONS.has(extension)
      && !/\.(test|spec)\.[cm]?[jt]sx?$/i.test(filePath)
      && !/\/(test|androidTest)\//.test(filePath.replace(/\\/g, '/'));
  }));
  const references: ClientReference[] = [];
  const seen = new Set<string>();

  const add = (path: string, method: string, filePath: string, dynamic: boolean, line: number) => {
    const normalized = normalizeClientPath(path);
    if (!normalized) return;
    const reference: ClientReference = {
      path: normalized,
      method,
      file: relative(repoRoot, filePath).replace(/\\/g, '/'),
      line,
      dynamic: dynamic || normalized.includes(DYNAMIC_SEGMENT),
    };
    const key = [reference.path, reference.method, reference.file, reference.line, reference.dynamic ? 'dynamic' : 'static'].join('|');
    if (seen.has(key)) return;
    seen.add(key);
    references.push(reference);
  };

  for (const filePath of files) {
    const text = readFileSync(filePath, 'utf8');
    const extension = filePath.slice(filePath.lastIndexOf('.')).toLowerCase();
    if (extension === '.kt' || extension === '.java') {
      const annotation = /@(GET|POST|PUT|PATCH|DELETE|HEAD|OPTIONS)\s*\(\s*["']([^"']+)["']\s*\)/g;
      for (const match of text.matchAll(annotation)) {
        const line = text.slice(0, match.index ?? 0).split(/\\r?\\n/).length;
        add(match[2], match[1], filePath, /[{}]/.test(match[2]), line);
      }
      continue;
    }

    const source = ts.createSourceFile(
      filePath,
      text,
      ts.ScriptTarget.Latest,
      true,
      extension === '.tsx' || extension === '.jsx' ? ts.ScriptKind.TSX : ts.ScriptKind.TS,
    );
    const base = findLocalApiBase(source);
    const visit = (node: ts.Node): void => {
      if (ts.isCallExpression(node)) {
        let callName = '';
        let pathIndex = 0;
        let optionsIndex = 1;
        let methodFromName = 'GET';
        let usesBase = false;
        const callee = node.expression;

        if (ts.isIdentifier(callee)) {
          callName = callee.text;
          if (callName === 'apiRequest' || callName === 'apiRequestOptional' || callName === 'fetch') {
            pathIndex = 0;
            optionsIndex = 1;
          } else if (callName === 'supplierFetch') {
            pathIndex = 0;
            optionsIndex = 2;
          } else if (callName === 'request' && base) {
            pathIndex = 0;
            optionsIndex = 1;
            usesBase = true;
          }
        } else if (ts.isPropertyAccessExpression(callee)) {
          const method = callee.name.text.toUpperCase();
          if (ROUTE_METHODS.has(method.toLowerCase())) {
            callName = 'method-client';
            methodFromName = method;
            pathIndex = 0;
            optionsIndex = 1;
          }
        }

        if (callName === 'fetch' && base && node.arguments[pathIndex]?.getText(source).includes('BASE')) {
          callName = ''; // Skip the implementation fetch inside a BASE-aware local request wrapper.
        }

        if (callName && node.arguments[pathIndex]) {
          const paths = resolveClientPathValues(node.arguments[pathIndex], source);
          const method = requestMethodFromOptions(node.arguments[optionsIndex], methodFromName);
          const line = source.getLineAndCharacterOfPosition(node.getStart(source)).line + 1;
          for (const candidate of paths) {
            const resolvedPath = usesBase
              ? combineClientBase(base, candidate.path)
              : normalizeClientPath(candidate.path);
            if (!resolvedPath) continue;
            add(resolvedPath, method, filePath, candidate.dynamic, line);
          }
        }
      }
      ts.forEachChild(node, visit);
    };
    visit(source);
  }

  return references;
}

function routePathCompatibility(
  routePath: string,
  clientPath: string,
  clientDynamic: boolean,
): { matches: boolean; dynamic: boolean } {
  const routeParts = normalizePath(routePath).split('/').filter(Boolean);
  const clientParts = normalizePath(clientPath).split('/').filter(Boolean);
  if (routeParts.length !== clientParts.length) return { matches: false, dynamic: false };

  let dynamic = clientDynamic;
  for (let index = 0; index < routeParts.length; index += 1) {
    const routePart = routeParts[index];
    const clientPart = clientParts[index];
    const routeIsParameter = routePart.startsWith(':') || routePart.startsWith('*');
    const clientIsParameter = clientPart === DYNAMIC_SEGMENT
      || (clientPart.startsWith('{') && clientPart.endsWith('}'));
    if (routeIsParameter || clientIsParameter) {
      dynamic = true;
      continue;
    }
    if (routePart !== clientPart) return { matches: false, dynamic: false };
  }
  return { matches: true, dynamic };
}

function routePathSpecificity(routePath: string): number {
  return normalizePath(routePath).split('/').filter(Boolean)
    .filter((part) => !part.startsWith(':') && !part.startsWith('*')).length;
}

function routePathShape(routePath: string): string {
  return normalizePath(routePath).split('/').filter(Boolean)
    .map((part) => part.startsWith(':') || part.startsWith('*') ? '*' : part)
    .join('/');
}

function clientPathShape(clientPath: string): string {
  return normalizePath(clientPath).split('/').filter(Boolean)
    .map((part) => part.includes(DYNAMIC_SEGMENT) || (part.startsWith('{') && part.endsWith('}')) ? '*' : part)
    .join('/');
}

function routeMethodAcceptsClientMethod(routeMethod: string, clientMethod: string): boolean {
  return routeMethod === 'ALL'
    || clientMethod === 'UNKNOWN'
    || routeMethod === clientMethod
    || (routeMethod === 'GET' && clientMethod === 'HEAD');
}

function routeClientMatch(
  route: RouteOccurrence,
  clients: ClientReference[],
  allRoutes: RouteOccurrence[],
): { status: RouteOccurrence['clientStatus']; methods: string[]; files: string[]; locations: string[] } {
  if (route.dynamicPath || route.path === '<dynamic>') {
    return { status: 'DYNAMIC_SERVER_PATH', methods: [], files: [], locations: [] };
  }

  const pathMatches = clients.flatMap((client) => {
    const compatibility = routePathCompatibility(route.path, client.path, client.dynamic);
    return compatibility.matches ? [{ ...client, pathMatchDynamic: compatibility.dynamic }] : [];
  });
  if (!pathMatches.length) return { status: 'NO_CLIENT_CONTRACT_MATCH', methods: [], files: [], locations: [] };

  const currentSpecificity = routePathSpecificity(route.path);
  const matching = pathMatches.filter((client) => {
    if (!routeMethodAcceptsClientMethod(route.method, client.method)) return false;

    // For a literal client path, prefer a more specific registered route over
    // a parameter route that happens to accept the same literal segment.
    if (!client.dynamic) {
      const moreSpecificSibling = allRoutes.some((candidate) =>
        candidate !== route
        && routeMethodAcceptsClientMethod(candidate.method, client.method)
        && routePathSpecificity(candidate.path) > currentSpecificity
        && routePathCompatibility(candidate.path, client.path, client.dynamic).matches);
      if (moreSpecificSibling) return false;
    }
    return true;
  });

  const mismatched = pathMatches.filter((client) => {
    if (routeMethodAcceptsClientMethod(route.method, client.method)) return false;

    // The same URL can legitimately expose several verbs. Do not report a
    // mismatch on GET /resource/:id when the client DELETE is served by the
    // sibling DELETE /resource/:id declaration.
    const servedByAnotherRoute = allRoutes.some((candidate) => {
      if (candidate === route || !routeMethodAcceptsClientMethod(candidate.method, client.method)) return false;
      if (!routePathCompatibility(candidate.path, client.path, client.dynamic).matches) return false;
      // For dynamic client paths, only an equivalent route shape proves that
      // the sibling verb serves the same template. Literal paths can use a
      // more-specific static declaration such as POST /files/upload.
      return !client.dynamic || routePathShape(candidate.path) === clientPathShape(client.path);
    });
    return !servedByAnotherRoute;
  });

  if (matching.length) {
    const staticMatch = matching.some((client) => !client.pathMatchDynamic);
    return {
      status: staticMatch ? 'STATIC_METHOD_MATCH' : 'DYNAMIC_METHOD_MATCH',
      methods: [...new Set(matching.map((client) => client.method))].sort(),
      files: [...new Set(matching.map((client) => client.file))].sort(),
      locations: [...new Set(matching.map((client) => client.file + ':' + client.line))].sort(),
    };
  }

  if (mismatched.length) {
    return {
      status: 'PATH_METHOD_MISMATCH',
      methods: [...new Set(mismatched.map((client) => client.method))].sort(),
      files: [...new Set(mismatched.map((client) => client.file))].sort(),
      locations: [...new Set(mismatched.map((client) => client.file + ':' + client.line))].sort(),
    };
  }

  return { status: 'NO_CLIENT_CONTRACT_MATCH', methods: [], files: [], locations: [] };
}

function collectJobInventory(registry: SourceRegistry, backendSrc: string): SystemMapReport['jobs'] {
  const jobsRoot = join(backendSrc, 'jobs');
  const jobFiles = walkFiles(jobsRoot, isProductionSourceFile);
  const importers = new Map<string, Set<string>>();

  for (const file of registry.allSourceFiles()) {
    for (const target of registry.moduleReferences(file)) {
      const callers = importers.get(target) || new Set<string>();
      callers.add(registry.relativePath(file));
      importers.set(target, callers);
    }
  }

  const indexFile = join(backendSrc, 'index.ts');
  const startupCalls = new Set<string>();
  const startupBindings = registry.importedBindings(indexFile);
  const indexSource = registry.load(indexFile).sourceFile;
  const visit = (node: ts.Node): void => {
    if (ts.isCallExpression(node) && ts.isIdentifier(node.expression)) startupCalls.add(node.expression.text);
    ts.forEachChild(node, visit);
  };
  visit(indexSource);

  return jobFiles.map((filePath) => {
    const importedBy = [...(importers.get(resolve(filePath)) || [])].sort();
    const bindingNames = [...startupBindings.entries()]
      .filter(([, binding]) => binding.filePath === resolve(filePath))
      .map(([localName]) => localName);
    const started = bindingNames.some((name) => startupCalls.has(name));
    return {
      file: registry.relativePath(filePath),
      importedBy,
      startedByServerEntrypoint: started,
      status: started
        ? 'STARTED_FROM_SERVER_ENTRYPOINT' as const
        : importedBy.length
          ? 'IMPORTED_BUT_NOT_STARTED_HERE' as const
          : 'NO_STATIC_IMPORT_CANDIDATE' as const,
    };
  }).sort((a, b) => a.file.localeCompare(b.file));
}

function countPrismaModels(schemaPath: string): number {
  const schema = readFileSync(schemaPath, 'utf8');
  return [...schema.matchAll(/^model\s+\w+\s*\{/gm)].length;
}

function uniqueRouteDeclarations(routes: RouteOccurrence[]): number {
  const unique = new Set(routes.map((route) => [
    route.file,
    route.router,
    route.method,
    route.declaredPath,
    route.dynamicPath ? 'dynamic' : 'literal',
  ].join('|')));
  return unique.size;
}

export function analyzeSystemMap(options: SystemMapOptions): SystemMapReport {
  const repoRoot = resolve(options.repoRoot);
  const backendSrc = join(repoRoot, 'dentvision-backend', 'src');
  const appFile = join(backendSrc, 'app.ts');
  const schemaPath = join(repoRoot, 'dentvision-backend', 'prisma', 'schema.prisma');
  if (!existsSync(appFile)) throw new Error('System map requires backend entrypoint: ' + appFile);
  if (!existsSync(schemaPath)) throw new Error('System map requires Prisma schema: ' + schemaPath);

  const registry = new SourceRegistry(repoRoot, backendSrc);
  const warnings: string[] = [];
  const reachableRouters = new Set<string>();
  const mounts = parseAppMounts(registry, appFile);
  for (const mount of mounts) {
    if (mount.dynamicPrefix) {
      warnings.push('Dynamic app.use mount in ' + registry.relativePath(appFile) + '; child route paths are marked dynamic.');
    }
  }
  const routeOccurrences: RouteOccurrence[] = [];

  mounts.forEach((mount, index) => {
    const mountId = String(index);
    routeOccurrences.push(...collectMountedRoutes(
      registry,
      mount.router,
      mount.prefix,
      mount.dynamicPrefix,
      mountId,
      new Set<string>(),
      warnings,
      reachableRouters,
    ));
  });

  for (const route of parseInlineAppRoutes(appFile, registry)) {
    routeOccurrences.push({
      method: route.method,
      path: route.dynamicPath ? '<dynamic>' : route.path,
      declaredPath: route.path,
      file: registry.relativePath(appFile),
      router: 'app',
      mountId: 'app',
      dynamicPath: route.dynamicPath,
      clientStatus: 'NO_CLIENT_CONTRACT_MATCH',
      clientMethods: [],
      clientFiles: [],
      clientLocations: [],
    });
  }

  const clients = collectClientReferences(repoRoot);
  const analysedRoutes = routeOccurrences.map((route) => {
    const match = routeClientMatch(route, clients, routeOccurrences);
    return { ...route, clientStatus: match.status, clientMethods: match.methods, clientFiles: match.files, clientLocations: match.locations };
  });

  const unmountedRouterCandidates: SystemMapReport['unmountedRouterCandidates'] = [];
  for (const filePath of registry.allSourceFiles()) {
    for (const routerName of registry.routerNames(filePath)) {
      const key = resolve(filePath) + '#' + routerName;
      if (reachableRouters.has(key)) continue;
      const declaredRoutes = getRouteDeclarations(registry.load(filePath).sourceFile, routerName).length;
      if (declaredRoutes) {
        unmountedRouterCandidates.push({
          file: registry.relativePath(filePath),
          router: routerName,
          declaredRoutes,
        });
      }
    }
  }
  unmountedRouterCandidates.sort((a, b) => (a.file + a.router).localeCompare(b.file + b.router));

  const routers = mounts.map((mount, index) => {
    const ownRoutes = analysedRoutes.filter((route) => route.mountId === String(index));
    return {
      prefix: mount.dynamicPrefix ? '<dynamic>' : mount.prefix,
      router: mount.router.routerName,
      file: registry.relativePath(mount.router.filePath),
      routeOccurrences: ownRoutes.length,
      staticMatches: ownRoutes.filter((route) => route.clientStatus === 'STATIC_METHOD_MATCH').length,
      possibleMatches: ownRoutes.filter((route) => route.clientStatus === 'DYNAMIC_METHOD_MATCH').length,
      methodMismatches: ownRoutes.filter((route) => route.clientStatus === 'PATH_METHOD_MISMATCH').length,
      noStaticMatches: ownRoutes.filter((route) => route.clientStatus === 'NO_CLIENT_CONTRACT_MATCH').length,
    };
  });

  const compiledRoleKeys = Object.keys(ROLE_PERMISSIONS).sort();
  const dynamicRoutes = analysedRoutes.filter((route) => route.clientStatus === 'DYNAMIC_SERVER_PATH').length;
  if (dynamicRoutes) warnings.push(dynamicRoutes + ' route occurrence(s) use computed server paths; static client reachability cannot be established for them.');
  const routesWithoutClientContractMatch = analysedRoutes
    .filter((route) => route.clientStatus === 'NO_CLIENT_CONTRACT_MATCH')
    .sort((a, b) => (a.path + a.method).localeCompare(b.path + b.method));
  const routesWithMethodMismatch = analysedRoutes
    .filter((route) => route.clientStatus === 'PATH_METHOD_MISMATCH')
    .sort((a, b) => (a.path + a.method).localeCompare(b.path + b.method));

  return {
    mountedRouterCount: mounts.length,
    uniqueRouteDeclarationCount: uniqueRouteDeclarations(analysedRoutes),
    mountedRouteOccurrenceCount: analysedRoutes.length,
    clientContractCount: clients.length,
    clientSourceFileCount: new Set(clients.map((client) => client.file)).size,
    staticClientMatchCount: analysedRoutes.filter((route) => route.clientStatus === 'STATIC_METHOD_MATCH').length,
    possibleClientMatchCount: analysedRoutes.filter((route) => route.clientStatus === 'DYNAMIC_METHOD_MATCH').length,
    pathMethodMismatchCount: routesWithMethodMismatch.length,
    noClientContractMatchCount: routesWithoutClientContractMatch.length,
    dynamicServerRouteCount: analysedRoutes.filter((route) => route.clientStatus === 'DYNAMIC_SERVER_PATH').length,
    prismaModelCount: countPrismaModels(schemaPath),
    compiledRoleKeyCount: compiledRoleKeys.length,
    compiledRoleKeys,
    routers,
    routesWithoutClientContractMatch,
    routesWithMethodMismatch,
    unmountedRouterCandidates,
    jobs: collectJobInventory(registry, backendSrc),
    analysisWarnings: [...new Set(warnings)].sort(),
  };
}

export function renderSystemMap(report: SystemMapReport): string {
  const lines: string[] = [];
  lines.push('# DentVision System Map', '', '> Generated by a TypeScript AST analyzer from the current repository source.', '');
  lines.push('## Summary', '');
  lines.push('- Mounted routers: **' + report.mountedRouterCount + '**');
  lines.push('- Unique route declarations reachable from the backend entrypoint: **' + report.uniqueRouteDeclarationCount + '**');
  lines.push('- Mounted route occurrences after router prefixes: **' + report.mountedRouteOccurrenceCount + '**');
  lines.push('- Extracted client request contracts: **' + report.clientContractCount + '** across **' + report.clientSourceFileCount + '** source files');
  lines.push('- Routes with static client path and HTTP-method matches: **' + report.staticClientMatchCount + '**');
  lines.push('- Routes with dynamic/template client and HTTP-method matches: **' + report.possibleClientMatchCount + '**');
  lines.push('- Routes with a path match but incompatible client HTTP method: **' + report.pathMethodMismatchCount + '**');
  lines.push('- Routes without a detected client path/method contract: **' + report.noClientContractMatchCount + '**');
  lines.push('- Routes whose server path is dynamic or unsupported: **' + report.dynamicServerRouteCount + '**');
  lines.push('- Prisma models: **' + report.prismaModelCount + '**');
  lines.push('- Compiled role keys in ROLE_PERMISSIONS: **' + report.compiledRoleKeyCount + '**');
  lines.push('');

  lines.push('## Mounted API routers', '');
  lines.push('| Prefix | Router | Source | Routes | Static method matches | Dynamic method matches | Method mismatch | No contract match |');
  lines.push('|---|---|---|---:|---:|---:|---:|---:|');
  for (const router of report.routers) {
    lines.push('| ' + router.prefix + ' | ' + router.router + ' | ' + router.file + ' | '
      + router.routeOccurrences + ' | ' + router.staticMatches + ' | ' + router.possibleMatches + ' | '
      + router.methodMismatches + ' | ' + router.noStaticMatches + ' |');
  }

  lines.push('', '## Server paths without a detected client contract', '');
  lines.push('These routes have no statically detected web or Android request with a compatible path and method. They may be external integrations, generated clients, other server-to-server consumers, or unsupported client call shapes; this is not proof of dead code.', '');
  if (!report.routesWithoutClientContractMatch.length) {
    lines.push('No routes without a client path/method contract were detected.', '');
  } else {
    lines.push('| Server method | Mounted path | Router | Source |');
    lines.push('|---|---|---|---|');
    for (const route of report.routesWithoutClientContractMatch) {
      lines.push('| ' + route.method + ' | ' + route.path + ' | ' + route.router + ' | ' + route.file + ' |');
    }
  }

  lines.push('', '## Client paths that match but use another HTTP method', '');
  if (!report.routesWithMethodMismatch.length) {
    lines.push('No path/method mismatches were detected.', '');
  } else {
    lines.push('| Server method | Client method(s) | Mounted path | Client callsite(s) | Router source |');
    lines.push('|---|---|---|---|---|');
    for (const route of report.routesWithMethodMismatch) {
      lines.push('| ' + route.method + ' | ' + (route.clientMethods.join(', ') || 'unknown') + ' | ' + route.path + ' | ' + (route.clientLocations.join(', ') || 'unknown') + ' | ' + route.file + ' |');
    }
  }

  lines.push('', '## Router declarations not reachable from app.ts', '');
  lines.push('These declarations were found in backend source but were not reached by static imports and router mounts from the Express entrypoint. Review before removal; dynamic imports, test harnesses, workers, and alternate entrypoints can be intentional consumers.', '');
  if (!report.unmountedRouterCandidates.length) {
    lines.push('No unmounted router candidates were detected.', '');
  } else {
    lines.push('| Source | Router | Declared routes |');
    lines.push('|---|---|---:|');
    for (const router of report.unmountedRouterCandidates) {
      lines.push('| ' + router.file + ' | ' + router.router + ' | ' + router.declaredRoutes + ' |');
    }
  }

  lines.push('', '## Background job source inventory', '');
  lines.push('A file under src/jobs is not automatically an active scheduled job. This table separates source files from jobs statically imported and invoked by the server entrypoint.', '');
  lines.push('| Source file | Status | Static importers |');
  lines.push('|---|---|---|');
  for (const job of report.jobs) {
    lines.push('| ' + job.file + ' | ' + job.status + ' | '
      + (job.importedBy.length ? job.importedBy.join(', ') : 'none detected') + ' |');
  }

  lines.push('', '## Compiled role keys', '');
  for (const role of report.compiledRoleKeys) lines.push('- ' + role);
  lines.push('');
  lines.push('ROLE_PERMISSIONS contains compiled role keys and compatibility aliases. It is not a complete runtime IAM or organization-role inventory; SUPERADMIN is handled through a separate wildcard check.', '');

  lines.push('## Analysis boundaries', '');
  lines.push('- Routes are discovered from static app.use mounts and nested router.use calls, resolving relative imports, named exports, default exports, and barrel re-exports.');
  lines.push('- HTTP route registrations are read from TypeScript syntax trees, including router.route(path).get(...) registrations. Computed route paths are reported separately.');
  lines.push('- Client contracts are extracted from apiRequest/apiRequestOptional/fetch/supplierFetch calls, module-local request wrappers with API BASE prefixes, method-style HTTP clients, and Retrofit HTTP annotations.');
  lines.push('- Matching compares HTTP method and normalized path shape; server parameters, client template segments and Retrofit {parameter} segments are treated as wildcards.');
  lines.push('- A static call-site match is evidence of a request declaration, not proof that the UI path is reachable or that the request succeeds at runtime.');
  lines.push('- No static client match does not mean an endpoint is unused. External consumers must be checked before removal.');
  lines.push('- Unmounted router and unreferenced job reports are candidates for manual review, not automatic deletion instructions.');
  lines.push('');
  lines.push('', '## Analyzer warnings', '');
  if (report.analysisWarnings.length) {
    for (const warning of report.analysisWarnings) lines.push('- ' + warning);
  } else {
    lines.push('No parser or nested-router cycle warnings were detected.');
  }
  lines.push('');
  lines.push('Regenerate with: npm run system-map --prefix dentvision-backend');
  lines.push('This file is generated; do not edit it manually.');
  lines.push('');
  return lines.join('\n');
}

export function generateSystemMap(repoRoot = REPO_ROOT): SystemMapReport {
  const report = analyzeSystemMap({ repoRoot });
  writeFileSync(join(resolve(repoRoot), 'docs', 'SYSTEM_MAP.md'), renderSystemMap(report));
  return report;
}

const invokedPath = process.argv[1] ? resolve(process.argv[1]) : '';
if (invokedPath && invokedPath === fileURLToPath(import.meta.url)) {
  const report = generateSystemMap();
  console.log('[system-map] ' + report.mountedRouterCount + ' routers, '
    + report.uniqueRouteDeclarationCount + ' unique route declarations, '
    + report.mountedRouteOccurrenceCount + ' mounted route occurrences, '
    + report.unmountedRouterCandidates.length + ' unmounted router candidates.');
}
