import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { analyzeSystemMap } from '../dentvision-backend/src/scripts/system-map.js';

function write(root: string, path: string, content: string): void {
  const fullPath = join(root, path);
  mkdirSync(fullPath.slice(0, fullPath.lastIndexOf('/')), { recursive: true });
  writeFileSync(fullPath, content);
}

test('system map resolves router exports, HTTP methods, API base prefixes, Retrofit annotations and jobs', () => {
  const tick = String.fromCharCode(96);
  const dollar = String.fromCharCode(36);
  const childTemplate = "childRouter.post(" + tick + '/computed/' + dollar + "{process.env.DYNAMIC_ROUTE}" + tick + ", () => undefined);";
  const clientTemplate = "export const user = (id: string) => api.get(" + tick + '/api/v1/users/' + dollar + "{id}" + tick + ");";
  const baseTemplate = "const BASE = " + tick + dollar + "{API_URL}/api/lab-orders/platform" + tick + ";";
  const fetchTemplate = "  return fetch(" + tick + dollar + "{BASE}" + dollar + "{path}" + tick + ", init);";
  const orderTemplate = "export const getOrderStatus = (id: string) => request(" + tick + '/orders/' + dollar + "{id}/status" + tick + ", { method: 'PATCH' });";
  const closeTemplate = "export const closeOrder = (id: string) => request(" + tick + '/orders/' + dollar + "{id}/close" + tick + ", { method: 'POST' });";
  const repoRoot = mkdtempSync(join(tmpdir(), 'dentvision-system-map-'));
  try {
    write(repoRoot, 'dentvision-backend/src/app.ts', [
      "import express from 'express';",
      "import apiRouter from './routes/index.js';",
      'const app = express();',
      "app.use('/api', apiRouter);",
      "app.get('/api/health', () => undefined);",
    ].join('\n'));

    write(repoRoot, 'dentvision-backend/src/routes/index.ts', [
      "export { default } from './main.routes.js';",
    ].join('\n'));

    write(repoRoot, 'dentvision-backend/src/routes/main.routes.ts', [
      "import { Router } from 'express';",
      "import { childRouter as child } from './child.routes.js';",
      "import { labRouter } from './lab.routes.js';",
      'const router = Router();',
      "router.get('/status', () => undefined);",
      "router.use('/v1', child);",
      "router.use('/lab-orders', labRouter);",
      'export default router;',
    ].join('\n'));

    write(repoRoot, 'dentvision-backend/src/routes/child.routes.ts', [
      "import { Router } from 'express';",
      'export const childRouter = Router();',
      "childRouter.route('/users/:userId').get(() => undefined);",
      childTemplate,
    ].join('\n'));

    write(repoRoot, 'dentvision-backend/src/routes/lab.routes.ts', [
      "import { Router } from 'express';",
      "import { labPlatformRouter } from './labPlatform.routes.js';",
      'export const labRouter = Router();',
      "labRouter.use('/platform', labPlatformRouter);",
    ].join('\n'));

    write(repoRoot, 'dentvision-backend/src/routes/labPlatform.routes.ts', [
      "import { Router } from 'express';",
      'export const labPlatformRouter = Router();',
      "labPlatformRouter.get('/orders', () => undefined);",
      "labPlatformRouter.patch('/orders/:id/status', () => undefined);",
      "labPlatformRouter.put('/orders/:id/close', () => undefined);",
    ].join('\n'));

    write(repoRoot, 'dentvision-backend/src/routes/orphan.routes.ts', [
      "import { Router } from 'express';",
      'export const orphanRouter = Router();',
      "orphanRouter.get('/orphan', () => undefined);",
    ].join('\n'));

    write(repoRoot, 'dentvision-backend/src/index.ts', [
      "import { startHeartbeat } from './jobs/heartbeat.js';",
      'startHeartbeat();',
    ].join('\n'));
    write(repoRoot, 'dentvision-backend/src/jobs/heartbeat.ts', 'export function startHeartbeat(): void {}');
    write(repoRoot, 'dentvision-backend/src/jobs/unreferencedWorker.ts', 'export function runWorker(): void {}');
    write(repoRoot, 'dentvision-backend/prisma/schema.prisma', 'model Patient { id String @id }');

    write(repoRoot, 'src/api.ts', [
      "export const status = () => api.get('/api/status');",
      clientTemplate,
    ].join('\n'));

    write(repoRoot, 'src/labPlatformApi.ts', [
      baseTemplate,
      'async function request(path: string, init?: RequestInit) {',
      fetchTemplate,
      '}',
      "export const getOrders = () => request('/orders');",
      orderTemplate,
      closeTemplate,
    ].join('\n'));

    write(repoRoot, 'android/app/src/main/Api.kt', [
      'interface Api {',
      '  @GET("api/health")',
      '  suspend fun health(): HealthResponse',
      '}',
    ].join('\n'));

    const report = analyzeSystemMap({ repoRoot });
    const routeKeys = report.routers.map((router) => router.prefix + ':' + router.routeOccurrences);
    assert.equal(report.mountedRouterCount, 1);
    assert.deepEqual(routeKeys, ['/api:6']);
    assert.equal(report.uniqueRouteDeclarationCount, 7);
    assert.equal(report.mountedRouteOccurrenceCount, 7);
    assert.equal(report.clientContractCount, 6);
    assert.equal(report.clientSourceFileCount, 3);
    assert.equal(report.staticClientMatchCount, 3);
    assert.equal(report.possibleClientMatchCount, 2);
    assert.equal(report.pathMethodMismatchCount, 1);
    assert.equal(report.noClientContractMatchCount, 0);
    assert.equal(report.dynamicServerRouteCount, 1);
    assert.equal(report.prismaModelCount, 1);
    assert.equal(report.routesWithMethodMismatch[0].method, 'PUT');
    assert.deepEqual(report.routesWithMethodMismatch[0].clientMethods, ['POST']);
    assert.deepEqual(report.routesWithMethodMismatch[0].clientFiles, ['src/labPlatformApi.ts']);
    assert.deepEqual(report.routesWithMethodMismatch[0].clientLocations, ['src/labPlatformApi.ts:7']);
    assert.deepEqual(report.unmountedRouterCandidates.map((candidate) => candidate.router), ['orphanRouter']);
    const heartbeat = report.jobs.find((job) => job.file.endsWith('heartbeat.ts'));
    const unreferenced = report.jobs.find((job) => job.file.endsWith('unreferencedWorker.ts'));
    assert.equal(heartbeat?.status, 'STARTED_FROM_SERVER_ENTRYPOINT');
    assert.equal(unreferenced?.status, 'NO_STATIC_IMPORT_CANDIDATE');
  } finally {
    rmSync(repoRoot, { recursive: true, force: true });
  }
});

test('system map strips query suffixes and does not confuse sibling verbs or literal routes', () => {
  const tick = String.fromCharCode(96);
  const dollar = String.fromCharCode(36);
  const queryCall = "const getUsers = (qs: string) => apiRequest(" + tick + '/api/admin/users' + dollar + "{qs ? '?' + qs : ''}" + tick + ");";
  const deleteCall = "const deleteUser = (id: string) => apiRequest(" + tick + '/api/admin/users/' + dollar + '{id}' + tick + ", { method: 'DELETE' });";
  const uploadCall = "const upload = () => apiRequest('/api/files/upload', { method: 'POST' });";
  const approvalsCall = "const getApprovals = (qs: string) => apiRequest(" + tick + '/api/ai/approvals' + dollar + "{qs}" + tick + ");";
  const deleteFileCall = "const deleteFile = (id: string) => apiRequest(" + tick + '/api/files/' + dollar + '{id}' + tick + ", { method: 'DELETE' });";
  const repoRoot = mkdtempSync(join(tmpdir(), 'dentvision-system-map-verbs-'));
  try {
    write(repoRoot, 'dentvision-backend/src/app.ts', [
      "import { Router } from 'express';",
      'const app = { use: (_path: string, _router: unknown) => undefined };',
      'const router = Router();',
      "router.get('/admin/users', () => undefined);",
      "router.get('/admin/users/:id', () => undefined);",
      "router.delete('/admin/users/:id', () => undefined);",
      "router.get('/files/:id', () => undefined);",
      "router.post('/files/upload', () => undefined);",
      "router.post('/ai/session', () => undefined);",
      "router.delete('/files/:id', () => undefined);",
      "app.use('/api', router);",
    ].join('\n'));
    write(repoRoot, 'dentvision-backend/src/index.ts', '');
    write(repoRoot, 'dentvision-backend/prisma/schema.prisma', 'model Patient { id String }');
    write(repoRoot, 'src/api.ts', [queryCall, deleteCall, uploadCall, deleteFileCall, approvalsCall].join('\n'));

    const report = analyzeSystemMap({ repoRoot });
    assert.equal(report.clientContractCount, 5);
    assert.equal(report.staticClientMatchCount, 2);
    assert.equal(report.possibleClientMatchCount, 2);
    assert.equal(report.pathMethodMismatchCount, 0);
    assert.equal(report.noClientContractMatchCount, 3);
    assert.deepEqual(
      report.routesWithoutClientContractMatch.map((route) => route.method + ' ' + route.path).sort(),
      ['GET /api/admin/users/:id', 'GET /api/files/:id', 'POST /api/ai/session'],
    );
    assert.equal(report.routesWithMethodMismatch.length, 0);
  } finally {
    rmSync(repoRoot, { recursive: true, force: true });
  }
});

test('system map resolves block-scoped query suffix variables in API request wrappers', () => {
  const repoRoot = mkdtempSync(join(tmpdir(), 'dentvision-system-map-local-query-'));
  try {
    write(repoRoot, 'dentvision-backend/src/app.ts', [
      "const app = { get: (_path: string, _handler: unknown) => undefined };",
      "app.get('/api/lab-orders/platform/finance/ledger', () => undefined);",
    ].join('\n'));
    write(repoRoot, 'dentvision-backend/src/index.ts', '');
    write(repoRoot, 'dentvision-backend/prisma/schema.prisma', 'model Patient { id String }');

    write(repoRoot, 'src/labPlatformApi.ts', [
      'const BASE = `${API_URL}/api/lab-orders/platform`;',
      'async function request(path: string, init?: RequestInit) {',
      '  return fetch(`${BASE}${path}`, init);',
      '}',
      'export function getLedger(params: { branchId?: string }) {',
      '  const suffix = params.branchId ? `?branchId=${encodeURIComponent(params.branchId)}` : "";',
      '  return request(`/finance/ledger${suffix}`);',
      '}',
    ].join('\n'));

    const report = analyzeSystemMap({ repoRoot });
    assert.equal(report.clientContractCount, 1);
    assert.equal(report.staticClientMatchCount, 1);
    assert.equal(report.noClientContractMatchCount, 0);
    assert.deepEqual(report.routesWithoutClientContractMatch, []);
  } finally {
    rmSync(repoRoot, { recursive: true, force: true });
  }
});

test('system map marks unmatched endpoints as review candidates rather than proven dead code', () => {
  const repoRoot = mkdtempSync(join(tmpdir(), 'dentvision-system-map-review-'));
  try {
    write(repoRoot, 'dentvision-backend/src/app.ts', [
      "import { Router } from 'express';",
      'const app = { use: (_path: string, _router: unknown) => undefined };',
      'const router = Router();',
      "router.post('/external/callback', () => undefined);",
      "app.use('/api', router);",
    ].join('\n'));
    write(repoRoot, 'dentvision-backend/src/index.ts', '');
    write(repoRoot, 'dentvision-backend/prisma/schema.prisma', 'model Patient { id String }');
    const report = analyzeSystemMap({ repoRoot });
    assert.equal(report.noClientContractMatchCount, 1);
    assert.equal(report.routesWithoutClientContractMatch[0].path, '/api/external/callback');
    assert.equal(report.routesWithoutClientContractMatch[0].clientStatus, 'NO_CLIENT_CONTRACT_MATCH');
  } finally {
    rmSync(repoRoot, { recursive: true, force: true });
  }
});

test('system map resolves tsconfig aliases and namespace exports while preserving dynamic mount prefixes', () => {
  const tick = String.fromCharCode(96);
  const dollar = String.fromCharCode(36);
  const repoRoot = mkdtempSync(join(tmpdir(), 'dentvision-system-map-dynamic-mount-'));
  try {
    write(repoRoot, 'dentvision-backend/tsconfig.json', JSON.stringify({
      compilerOptions: {
        target: 'ES2022',
        module: 'NodeNext',
        moduleResolution: 'NodeNext',
        baseUrl: '.',
        paths: { '@/*': ['src/*'] },
      },
      include: ['src/**/*'],
    }));
    write(repoRoot, 'dentvision-backend/src/app.ts', [
      "import express from 'express';",
      "import * as routeModule from '@/routes/index.js';",
      'const app = express();',
      'const rootRouter = express.Router();',
      'app.use(' + tick + '/api/' + dollar + '{process.env.TENANT_ID}' + tick + ', rootRouter);',
      "rootRouter.use('/v1', routeModule.childRouter);",
    ].join(String.fromCharCode(10)));
    write(repoRoot, 'dentvision-backend/src/routes/index.ts', [
      "export * from './child.routes.js';",
    ].join(String.fromCharCode(10)));
    write(repoRoot, 'dentvision-backend/src/routes/child.routes.ts', [
      "import { Router } from 'express';",
      'export const childRouter = Router();',
      "childRouter.get('/health', () => undefined);",
    ].join(String.fromCharCode(10)));
    write(repoRoot, 'dentvision-backend/src/index.ts', '');
    write(repoRoot, 'dentvision-backend/prisma/schema.prisma', 'model Patient { id String @id }');

    const report = analyzeSystemMap({ repoRoot });
    assert.equal(report.mountedRouterCount, 1);
    assert.equal(report.mountedRouteOccurrenceCount, 1);
    assert.equal(report.dynamicServerRouteCount, 1);
    assert.equal(report.staticClientMatchCount, 0);
    assert.equal(report.routers[0].prefix, '<dynamic>');
    assert.equal(report.routesWithoutClientContractMatch.length, 0);
    assert.equal(report.unmountedRouterCandidates.length, 0);
    assert.ok(report.analysisWarnings.some((warning) => warning.includes('Dynamic app.use mount')));
  } finally {
    rmSync(repoRoot, { recursive: true, force: true });
  }
});

test('system map resolves a const route prefix and treats middleware as middleware', () => {
  const repoRoot = mkdtempSync(join(tmpdir(), 'dentvision-system-map-const-mount-'));
  try {
    write(repoRoot, 'dentvision-backend/src/app.ts', [
      "import { Router } from 'express';",
      "const API_PREFIX = '/api/v2';",
      'const authMiddleware = (_req: unknown, _res: unknown, next: () => void) => next();',
      'const app = { use: (..._args: unknown[]) => undefined };',
      'const router = Router();',
      'const middlewareRouter = Router();',
      "router.get('/health', () => undefined);",
      "middlewareRouter.get('/ready', () => undefined);",
      'app.use(API_PREFIX, router);',
      'app.use(authMiddleware, middlewareRouter);',
    ].join(String.fromCharCode(10)));
    write(repoRoot, 'dentvision-backend/src/index.ts', '');
    write(repoRoot, 'dentvision-backend/prisma/schema.prisma', 'model Patient { id String @id }');

    const report = analyzeSystemMap({ repoRoot });
    assert.equal(report.mountedRouterCount, 2);
    assert.deepEqual(report.routers.map((router) => router.prefix), ['/api/v2', '/']);
    assert.equal(report.mountedRouteOccurrenceCount, 2);
    assert.equal(report.dynamicServerRouteCount, 0);
  } finally {
    rmSync(repoRoot, { recursive: true, force: true });
  }
});


test('system map preserves dynamic prefixes from nested router.use mounts', () => {
  const tick = String.fromCharCode(96);
  const dollar = String.fromCharCode(36);
  const repoRoot = mkdtempSync(join(tmpdir(), 'dentvision-system-map-nested-dynamic-'));
  try {
    write(repoRoot, 'dentvision-backend/src/app.ts', [
      "import { Router } from 'express';",
      'const app = { use: (..._args: unknown[]) => undefined };',
      'const parentRouter = Router();',
      'const childRouter = Router();',
      "app.use('/api', parentRouter);",
      'parentRouter.use(' + tick + '/tenant/' + dollar + '{process.env.TENANT_ID}' + tick + ', childRouter);',
      "childRouter.get('/health', () => undefined);",
    ].join(String.fromCharCode(10)));
    write(repoRoot, 'dentvision-backend/src/index.ts', '');
    write(repoRoot, 'dentvision-backend/prisma/schema.prisma', 'model Patient { id String @id }');

    const report = analyzeSystemMap({ repoRoot });
    assert.equal(report.mountedRouterCount, 1);
    assert.equal(report.mountedRouteOccurrenceCount, 1);
    assert.equal(report.dynamicServerRouteCount, 1);
    assert.equal(report.routesWithoutClientContractMatch.length, 0);
    assert.ok(report.analysisWarnings.some((warning) => warning.includes('Dynamic nested router mount')));
  } finally {
    rmSync(repoRoot, { recursive: true, force: true });
  }
});
