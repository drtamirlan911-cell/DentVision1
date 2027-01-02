import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

describe('medical laboratory order response serialization', () => {
  const source = readFileSync(
    resolve(process.cwd(), 'dentvision-backend/src/modules/lab/medicalLab.routes.ts'),
    'utf8',
  );

  const routeSection = (startMarker: string, endMarker?: string) => {
    const start = source.indexOf(startMarker);
    expect(start, `missing route: ${startMarker}`).toBeGreaterThanOrEqual(0);
    const end = endMarker ? source.indexOf(endMarker, start + startMarker.length) : source.length;
    expect(end, `missing route boundary after: ${startMarker}`).toBeGreaterThan(start);
    return source.slice(start, end);
  };

  it('serializes BigInt on every order mutation response that returns getOrder()', () => {
    const routes = [
      routeSection(
        "medicalLabLifecycleRouter.post('/direct-intakes/:id/convert'",
        "medicalLabLifecycleRouter.post('/direct-intakes/:id/status'",
      ),
      routeSection(
        "medicalLabLifecycleRouter.post('/orders/:id/status'",
        "medicalLabLifecycleRouter.post('/orders/:id/results'",
      ),
      routeSection(
        "medicalLabLifecycleRouter.post('/orders/:id/results'",
        "medicalLabLifecycleRouter.post('/orders/:id/quality-control'",
      ),
      routeSection(
        "medicalLabLifecycleRouter.post('/orders/:id/quality-control'",
        "medicalLabLifecycleRouter.post('/orders/:id/verify'",
      ),
      routeSection(
        "medicalLabLifecycleRouter.post('/orders/:id/verify'",
        "medicalLabLifecycleRouter.post('/orders/:id/interpretation'",
      ),
      routeSection(
        "medicalLabLifecycleRouter.post('/orders/:id/interpretation'",
      ),
    ];

    for (const route of routes) {
      expect(route).toContain('data: serializeBigInt(await getOrder(');
    }
    expect(source).not.toMatch(/data:\\s*await getOrder\\(/);
  });
});
