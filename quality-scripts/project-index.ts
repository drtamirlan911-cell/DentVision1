import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = process.cwd();
const indexDir = path.join(root, '.dentvision');
const ignored = new Set(['node_modules', '.git', 'dist', 'build', 'coverage', '.next', '.gradle']);

function walk(dir: string): string[] {
  if (!fs.existsSync(dir)) return [];
  const out: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (ignored.has(entry.name)) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...walk(full));
    else out.push(full);
  }
  return out;
}

function textFiles(): string[] {
  return walk(root).filter((file) => /\.(ts|tsx|js|jsx|kt|java|json|md|yml|yaml|prisma)$/.test(file));
}

function rel(file: string): string {
  return path.relative(root, file).split(path.sep).join('/');
}

function read(file: string): string {
  try { return fs.readFileSync(file, 'utf8'); } catch { return ''; }
}

function unique(values: string[]): string[] {
  return [...new Set(values)].sort();
}

function isTestSource(name: string): boolean {
  return /(?:^|\/)(?:__tests__|e2e)(?:\/|$)|\.(?:test|spec)\.[^.]+$/i.test(name);
}

/** Extract only React Router declarations, never Link/to navigation destinations. */
export function extractWebRoutesFromSource(source: string, name: string): { path: string; source: string }[] {
  if (isTestSource(name) || !/\.(tsx|jsx)$/.test(name)) return [];
  const routes: { path: string; source: string }[] = [];
  for (const match of source.matchAll(/<Route\b([^>]*)>/gs)) {
    const pathMatch = match[1].match(/\bpath\s*=\s*["'`]([^"'`]+)["'`]/);
    if (pathMatch) routes.push({ path: pathMatch[1], source: name });
  }
  return routes;
}

/** Only Express route modules are API inventory sources; helper .get() calls are not endpoints. */
export function extractBackendRoutesFromSource(source: string, name: string): { method: string; path: string; source: string }[] {
  if (isTestSource(name)) return [];
  const isRouteModule = /(?:^|\/)[^/]+\.routes\.(?:ts|js)$/.test(name)
    || /(?:^|\/)compatRouter\.(?:ts|js)$/.test(name);
  const isHealthRouteModule = name.endsWith('dentvision-backend/src/app.ts');
  if (!name.includes('dentvision-backend/') || (!isRouteModule && !isHealthRouteModule)) return [];
  const routes: { method: string; path: string; source: string }[] = [];
  const re = /\b(?:[A-Za-z_$][\w$]*Router|router|app)\.(get|post|put|patch|delete|options|head)\s*\(\s*["'\x60]([^"'\x60]+)["'\x60]/g;
  for (const match of source.matchAll(re)) {
    routes.push({ method: match[1].toUpperCase(), path: match[2], source: name });
  }
  return routes;
}

/** Canonical roles come from the Prisma UserRole enum plus the partner role registry. */
export function extractRolesFromSources(sources: { name: string; source: string }[]): string[] {
  const roles = new Set<string>();
  for (const { name, source } of sources) {
    if (name.endsWith('schema.prisma')) {
      const enumBlock = source.match(/enum\s+UserRole\s*\{([\s\S]*?)\}/);
      for (const line of (enumBlock?.[1] || '').split('\n')) {
        const roleName = line.trim().match(/^([A-Z][A-Z0-9_]*)$/)?.[1];
        if (roleName) roles.add(roleName);
      }
    }
    if (name.endsWith('roleAccessRegistry.ts')) {
      for (const match of source.matchAll(/\brole\(\s*['"`]([A-Z][A-Z0-9_]*)['"`]/g)) {
        roles.add(match[1]);
      }
    }
  }
  return unique([...roles]);
}

/** Count actual workspace page components, not every helper identifier ending in Clinic/Workspace. */
export function extractWorkspaceComponents(files: string[]): string[] {
  return unique(files
    .map((file) => rel(file))
    .filter((name) => /^(?:src\/pages|src\/layouts)\//.test(name))
    .filter((name) => /(?:Workspace|WorkspacePage)\.(?:tsx|ts)$/.test(name))
    .map((name) => path.basename(name).replace(/\.(?:tsx|ts)$/, '')));
}

function extractRoutes(files: string[]) {
  const web: { path: string; source: string }[] = [];
  const backend: { method: string; path: string; source: string }[] = [];
  for (const file of files) {
    const source = read(file);
    const name = rel(file);
    web.push(...extractWebRoutesFromSource(source, name));
    backend.push(...extractBackendRoutesFromSource(source, name));
  }
  return { web, backend };
}

function extractTests(files: string[]) {
  return files.filter((f) => /(test|spec|e2e)/i.test(f)).map(rel);
}

function extractAndroidScreens(files: string[]) {
  return files.filter((f) => f.includes('/android/') && /(?:Screen|Activity|Fragment)\.(kt|java)$/.test(f)).map(rel);
}

function extractSecurity(files: string[]) {
  const groups = {
    authMiddlewareReferences: ['auth', 'authenticate', 'requireAuth'],
    rbacReferences: ['rbac', 'requireRole', 'roleAccess', 'permission'],
    auditReferences: ['audit', 'AuditLog'],
    idempotencyReferences: ['idempotency', 'Idempotency'],
  } as const;
  const result: Record<string, string[]> = {};
  for (const [key, needles] of Object.entries(groups)) {
    result[key] = files.filter((f) => {
      const source = read(f);
      return needles.some((needle) => source.includes(needle));
    }).map(rel);
  }
  return result;
}

function writeJson(name: string, value: unknown) {
  fs.mkdirSync(indexDir, { recursive: true });
  fs.writeFileSync(path.join(indexDir, name), JSON.stringify(value, null, 2) + '\n');
}

export function generateProjectIndex() {
  const files = textFiles();
  const { web, backend } = extractRoutes(files);
  const roleSources = files.map((file) => ({ name: rel(file), source: read(file) }));
  const roles = extractRolesFromSources(roleSources);
  const tests = extractTests(files);
  const workspaces = extractWorkspaceComponents(files);
  const androidScreens = extractAndroidScreens(files);
  const security = extractSecurity(files);
  // .dentvision/current-state.json is curated from DENTVISION_CONTEXT.md; do not overwrite it.

  writeJson('routes.json', { generated: true, generator: 'quality-scripts/project-index.ts', webRoutes: web, backendRoutes: backend });
  writeJson('api.json', { generated: true, generator: 'quality-scripts/project-index.ts', backendRoutes: backend, frontendApiFiles: files.filter((f) => /src\/(lib|api|services)/.test(rel(f))).map(rel) });
  writeJson('roles.json', { generated: true, generator: 'quality-scripts/project-index.ts', roles, accessControlFiles: files.filter((f) => /(roleAccess|rbac|permission)/i.test(rel(f))).map(rel) });
  writeJson('workspaces.json', { generated: true, generator: 'quality-scripts/project-index.ts', workspaces, workspaceFiles: files.filter((f) => /(?:Workspace|WorkspacePage)\.(?:tsx|ts)$/.test(rel(f)) && /^(?:src\/pages|src\/layouts)\//.test(rel(f))).map(rel), isolationRequired: true });
  writeJson('tests.json', { generated: true, generator: 'quality-scripts/project-index.ts', testFiles: tests, commands: { lint: 'npm run lint', typecheck: 'npm run typecheck', unit: 'npm test', e2e: 'npm run test:e2e', quality: 'npm run quality:ci' } });
  writeJson('security.json', { generated: true, generator: 'quality-scripts/project-index.ts', requirements: ['authentication', 'RBAC', 'workspace/tenant isolation', 'ownership checks', 'idempotency', 'audit trail', 'authenticated realtime notifications', 'no secrets in source'], ...security });
  writeJson('parity.json', { generated: true, generator: 'quality-scripts/project-index.ts', webRoutes: web.map((x) => x.path), androidScreens, paritySourceFiles: files.filter((f) => f.includes('/android/') || f.startsWith(path.join(root, 'src'))).map(rel) });

  console.log(`DentVision index generated: ${files.length} files, ${web.length} web route declarations, ${backend.length} backend route declarations, ${roles.length} canonical roles, ${workspaces.length} workspace components, ${tests.length} test files, ${androidScreens.length} Android screens.`);
}

const invokedScript = process.argv[1] ? path.resolve(process.argv[1]) : '';
if (invokedScript === fileURLToPath(import.meta.url)) generateProjectIndex();
