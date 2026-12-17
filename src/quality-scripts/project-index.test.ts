import { describe, expect, it } from 'vitest';
import {
  extractBackendRoutesFromSource,
  extractRolesFromSources,
  extractWebRoutesFromSource,
  extractWorkspaceComponents,
} from '../../quality-scripts/project-index';

describe('project index source extraction', () => {
  it('counts React Router declarations but ignores navigation links and test fixtures', () => {
    const source = `
      <Routes>
        <Route path="/crm/patients" element={<Patients />} />
        <Route path="diagnostics" element={<Diagnostics />} />
        <Link to="/shop">Market</Link>
      </Routes>
    `;

    expect(extractWebRoutesFromSource(source, 'src/index.tsx')).toEqual([
      { path: '/crm/patients', source: 'src/index.tsx' },
      { path: 'diagnostics', source: 'src/index.tsx' },
    ]);
    expect(extractWebRoutesFromSource(
      '<Route path="/fake" element={<Fake />} />',
      'src/pages/example.test.tsx',
    )).toEqual([]);
  });

  it('counts Express endpoints only in backend route modules', () => {
    const source = `
      router.get('/patients', handler);
      router.post('/patients', handler);
      await tx.user.delete({ where: { id: 'u1' } });
      await prisma.patient.findMany({ where: { id: 'p1' } });
    `;

    expect(extractBackendRoutesFromSource(
      source,
      'dentvision-backend/src/modules/patients/patients.routes.ts',
    )).toEqual([
      { method: 'GET', path: '/patients', source: 'dentvision-backend/src/modules/patients/patients.routes.ts' },
      { method: 'POST', path: '/patients', source: 'dentvision-backend/src/modules/patients/patients.routes.ts' },
    ]);
    expect(extractBackendRoutesFromSource(
      "client.get('retry-after');",
      'dentvision-backend/src/lib/providerFetch.ts',
    )).toEqual([]);
    expect(extractBackendRoutesFromSource(
      "app.get('/api/health', handler);",
      'dentvision-backend/src/app.ts',
    )).toEqual([
      { method: 'GET', path: '/api/health', source: 'dentvision-backend/src/app.ts' },
    ]);
    expect(extractBackendRoutesFromSource(
      "router.get('/fake');",
      'dentvision-backend/src/modules/patients/patients.routes.test.ts',
    )).toEqual([]);
  });

  it('unions global Prisma roles with canonical partner role definitions', () => {
    const roles = extractRolesFromSources([
      {
        name: 'dentvision-backend/prisma/schema.prisma',
        source: `
          enum UserRole {
            OWNER
            SUPERADMIN
            PLATFORM_OWNER
          }
        `,
      },
      {
        name: 'dentvision-backend/src/lib/roleAccessRegistry.ts',
        source: `
          role('DIAGNOSTIC_OWNER', 'DIAGNOSTIC_CENTER', 'Owner', 'Description', 'ORGANIZATION', []);
          role('LAB_FINANCE', 'DENTAL_LAB', 'Finance', 'Description', 'ORGANIZATION', []);
        `,
      },
    ]);

    expect(roles).toEqual(['DIAGNOSTIC_OWNER', 'LAB_FINANCE', 'OWNER', 'PLATFORM_OWNER', 'SUPERADMIN']);
  });

  it('counts workspace page components rather than similarly named helpers', () => {
    const root = process.cwd();
    expect(extractWorkspaceComponents([
      `${root}/src/pages/diagnostics/workspace/DiagnosticWorkspace.tsx`,
      `${root}/src/pages/bi/BIWorkspace.tsx`,
      `${root}/src/lib/activeWorkspace.ts`,
      `${root}/dentvision-backend/src/modules/organizations/activateClinic.ts`,
    ])).toEqual(['BIWorkspace', 'DiagnosticWorkspace']);
  });
});
