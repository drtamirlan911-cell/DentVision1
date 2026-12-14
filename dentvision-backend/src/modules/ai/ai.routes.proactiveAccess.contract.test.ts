import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const routeSource = readFileSync(
  resolve(process.cwd(), 'dentvision-backend/src/modules/ai/ai.routes.ts'),
  'utf8',
);
const start = routeSource.indexOf('async function canUseClinicWideAiData');
const end = routeSource.indexOf('\n}\n', start);
const guardSource = start >= 0 && end > start ? routeSource.slice(start, end + 3) : '';

describe('AI clinic-wide shortcut query budget', () => {
  it('resolves effective access before deciding whether the caller can use clinic-wide data', () => {
    expect(start).toBeGreaterThanOrEqual(0);
    expect(guardSource).toContain('resolveAiToolAccess(');
    expect(guardSource).toContain("if (!['OWNER', 'ADMIN'].includes(role)) return false;");
  });

  it('does not hydrate the full workspace inventory for staff or a selected branch', () => {
    const staffGate = guardSource.indexOf("if (!['OWNER', 'ADMIN'].includes(role)) return false;");
    const branchGate = guardSource.indexOf('if (requestedBranchId) return false;');
    const contextHydration = guardSource.indexOf('buildAiContext(req, {})');

    expect(staffGate).toBeGreaterThanOrEqual(0);
    expect(branchGate).toBeGreaterThan(staffGate);
    expect(contextHydration).toBeGreaterThan(branchGate);
  });

  it('still verifies an automatically resolved branch before allowing clinic-wide shortcuts', () => {
    expect(guardSource).toContain('context?.branch?.id || null');
    expect(guardSource).toContain('canUseClinicWideAiShortcuts(');
  });
});
