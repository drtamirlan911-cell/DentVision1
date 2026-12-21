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

test('system map resolves app mounts, barrel exports, nested routers, templates and job startup wiring', () => {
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
      'const router = Router();',
      "router.get('/status', () => undefined);",
      "router.use('/v1', child);",
      'export default router;',
    ].join('\n'));

    const tick = String.fromCharCode(96);
    const dollar = '$';
    const childTemplate = "childRouter.post(" + tick + '/computed/' + dollar + "{process.env.DYNAMIC_ROUTE}" + tick + ", () => undefined);";
    write(repoRoot, 'dentvision-backend/src/routes/child.routes.ts', [
      "import { Router } from 'express';",
      'export const childRouter = Router();',
      "childRouter.route('/users/:userId').get(() => undefined);",
      childTemplate,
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
    write(repoRoot, 'dentvision-backend/prisma/schema.prisma', 'model Patient {\\n  id String @id\\n}\\n');

    const clientTemplate = "export const user = (id: string) => api.get(" + tick + '/api/v1/users/' + dollar + '{id}' + tick + ');';
    write(repoRoot, 'src/api.ts', [
      "export const status = () => api.get('/api/status');",
      clientTemplate,
    ].join('\n'));
    write(repoRoot, 'android/app/src/main/Api.kt', 'const val HEALTH_PATH = "/api/health"');

    const report = analyzeSystemMap({ repoRoot });
    const routeKeys = report.routers.map((router) => router.prefix + ':' + router.routeOccurrences);

    assert.equal(report.mountedRouterCount, 1);
    assert.deepEqual(routeKeys, ['/api:4']);
    assert.equal(report.mountedRouteOccurrenceCount, 4);
    assert.equal(report.staticClientMatchCount, 2);
    assert.equal(report.possibleClientMatchCount, 1);
    assert.equal(report.dynamicServerRouteCount, 1);
    assert.equal(report.noStaticClientMatchCount, 0);
    assert.equal(report.prismaModelCount, 1);

    assert.deepEqual(
      report.unmountedRouterCandidates.map((candidate) => candidate.router),
      ['orphanRouter'],
    );

    const heartbeat = report.jobs.find((job) => job.file.endsWith('heartbeat.ts'));
    const unreferenced = report.jobs.find((job) => job.file.endsWith('unreferencedWorker.ts'));
    assert.equal(heartbeat?.status, 'STARTED_FROM_SERVER_ENTRYPOINT');
    assert.equal(unreferenced?.status, 'NO_STATIC_IMPORT_CANDIDATE');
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
    assert.equal(report.noStaticClientMatchCount, 1);
    assert.equal(report.routesWithoutStaticClientMatch[0].path, '/api/external/callback');
    assert.equal(report.routesWithoutStaticClientMatch[0].clientStatus, 'NO_STATIC_MATCH');
  } finally {
    rmSync(repoRoot, { recursive: true, force: true });
  }
});
