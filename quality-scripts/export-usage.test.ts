import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { analyzeExportUsage } from './export-usage.js';

function write(root: string, path: string, content: string): void {
  const fullPath = join(root, path);
  mkdirSync(fullPath.slice(0, fullPath.lastIndexOf('/')), { recursive: true });
  writeFileSync(fullPath, content);
}

test('export usage audit separates production, test-only, barrel and dynamic references', () => {
  const repoRoot = mkdtempSync(join(tmpdir(), 'dentvision-export-usage-'));
  try {
    write(repoRoot, 'tsconfig.json', JSON.stringify({
      compilerOptions: {
        target: 'ES2020',
        module: 'ESNext',
        moduleResolution: 'Bundler',
        jsx: 'react-jsx',
        strict: true,
        skipLibCheck: true,
        noEmit: true,
      },
      include: ['src'],
    }));

    write(repoRoot, 'dentvision-backend/package.json', JSON.stringify({
      scripts: { 'cron:one-off': 'tsx ./src/jobs/oneOff.ts' },
    }));

    write(repoRoot, 'dentvision-backend/tsconfig.json', JSON.stringify({
      compilerOptions: {
        target: 'ES2022',
        module: 'NodeNext',
        moduleResolution: 'NodeNext',
        strict: true,
        skipLibCheck: true,
        noEmit: true,
        rootDir: '.',
      },
      include: ['src/**/*'],
      exclude: ['node_modules', 'dist'],
    }));

    write(repoRoot, 'src/main.ts', [
      "import { used } from './lib';",
      'used();',
      "const loadPage = () => import('./Page');",
      'void loadPage;',
    ].join('\n'));
    write(repoRoot, 'src/lib.ts', [
      'export function used(): void {}',
      'export const unused = 1;',
      'export const testedOnly = 2;',
      'export const localBarrelOnly = 3;',
      'export function usedThroughNamespace(): void {}',
    ].join('\n'));
    write(repoRoot, 'src/namespace-consumer.ts', [
      "import * as library from './lib';",
      'library.usedThroughNamespace();',
    ].join('\n'));
    write(repoRoot, 'src/lib.test.ts', [
      "import { testedOnly } from './lib';",
      'assert.equal(testedOnly, 2);',
    ].join('\n'));
    write(repoRoot, 'src/Page.tsx', 'export default function Page() { return null; }');
    write(repoRoot, 'src/index.ts', "export { published } from './public';");
    write(repoRoot, 'src/local-barrel.ts', [
      "import { localBarrelOnly } from './lib';",
      'export { localBarrelOnly as publicLocalBarrelOnly };',
    ].join('\n'));
    write(repoRoot, 'src/public.ts', "export const published = 'public';");

    write(repoRoot, 'dentvision-backend/src/main.ts', [
      "import { usedBackend } from './lib.js';",
      'usedBackend();',
    ].join('\n'));
    write(repoRoot, 'dentvision-backend/src/lib.ts', [
      'export function usedBackend(): void {}',
      'export const unusedBackend = 1;',
      'export const testedBackend = 2;',
    ].join('\n'));
    write(repoRoot, 'dentvision-backend/src/lib.test.ts', "import { testedBackend } from './lib.js'; void testedBackend;");
    write(repoRoot, 'dentvision-backend/src/jobs/oneOff.ts', 'export function runOneOff(): void {}\\nexport function helperUsedOnlyByRuntimeReflection(): void {}');

    const report = analyzeExportUsage(repoRoot);
    const byName = new Map(report.findings.map((finding) => [finding.project + ':' + finding.name, finding.status]));

    assert.equal(byName.get('web:used'), 'HAS_PRODUCTION_REFERENCE');
    assert.equal(byName.get('web:usedThroughNamespace'), 'HAS_PRODUCTION_REFERENCE');
    assert.equal(byName.get('web:testedOnly'), 'TEST_ONLY_REFERENCE');
    assert.equal(byName.get('web:published'), 'REEXPORTED');
    assert.equal(byName.get('web:localBarrelOnly'), 'REEXPORTED');
    assert.equal(byName.get('web:default'), 'DYNAMIC_MODULE');
    assert.equal(byName.get('web:unused'), 'NO_STATIC_REFERENCE');
    assert.equal(byName.get('backend:usedBackend'), 'HAS_PRODUCTION_REFERENCE');
    assert.equal(byName.get('backend:testedBackend'), 'TEST_ONLY_REFERENCE');
    assert.equal(byName.get('backend:unusedBackend'), 'NO_STATIC_REFERENCE');
    assert.equal(byName.get('backend:runOneOff'), 'ENTRYPOINT');
    assert.equal(byName.get('backend:helperUsedOnlyByRuntimeReflection'), 'ENTRYPOINT');

    assert.deepEqual(
      report.deletionCandidates.map((candidate) => candidate.project + ':' + candidate.name).sort(),
      ['backend:unusedBackend', 'web:unused'],
    );
  } finally {
    rmSync(repoRoot, { recursive: true, force: true });
  }
});
