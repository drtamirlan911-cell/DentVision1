import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

describe('organization legal owner authority contract', () => {
  it('recognizes only organization-scoped legal owner roles for clinics and corporate organizations', () => {
    const source = readFileSync(resolve(process.cwd(), 'dentvision-backend/src/lib/organizationLegalAccess.ts'), 'utf8');
    expect(source).toContain("case 'CLINIC': return ['owner', 'org_owner']");
    expect(source).toContain("case 'CORPORATE': return ['owner', 'org_owner']");
    expect(source).toContain("scopeType: 'organization'");
    expect(source).toContain("scopeId: organizationId");
  });

  it('requires canonical Academy.ownerId and a scoped academy owner or legacy lecturer role', () => {
    const source = readFileSync(resolve(process.cwd(), 'dentvision-backend/src/lib/organizationLegalAccess.ts'), 'utf8');
    const start = source.indexOf("if (String(organizationType || '').toUpperCase() === 'ACADEMY')");
    const end = source.indexOf('const roleKeys', start);
    const academyBlock = source.slice(start, end);
    expect(academyBlock).toContain("academy?.ownerId !== userId");
    expect(academyBlock).toContain("scopeType: 'organization'");
    expect(academyBlock).toContain("scopeId: organizationId");
    expect(academyBlock).toContain("role: { key: { in: ['academy_owner', 'lecturer'] } }");
  });

  it('does not grant organization legal access by a global role label alone', () => {
    const source = readFileSync(resolve(process.cwd(), 'dentvision-backend/src/lib/organizationLegalAccess.ts'), 'utf8');
    expect(source).toContain('person: { userId, organizationId }');
    expect(source).toContain("scopeType: 'organization'");
    expect(source).toContain('scopeId: organizationId');
  });
});
