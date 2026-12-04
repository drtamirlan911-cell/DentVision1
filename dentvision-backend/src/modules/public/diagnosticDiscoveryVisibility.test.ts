import { describe, expect, it } from 'vitest';
import { hasPublicDiagnosticStudies } from './diagnosticDiscoveryVisibility.js';

describe('public diagnostic discovery visibility', () => {
  it('hides centers without selectable active studies', () => {
    expect(hasPublicDiagnosticStudies({ studies: [] })).toBe(false);
    expect(hasPublicDiagnosticStudies({ studies: null })).toBe(false);
    expect(hasPublicDiagnosticStudies({})).toBe(false);
  });

  it('keeps centers with at least one selectable active study', () => {
    expect(hasPublicDiagnosticStudies({ studies: [{ id: 'study-1', name: 'OPG' }] })).toBe(true);
  });
});
