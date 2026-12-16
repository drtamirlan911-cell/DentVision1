import { describe, expect, it } from 'vitest';
import { resolveDiagnosticWorkspaceEntityId } from './diagnosticsWorkspaceContext';

describe('diagnostic workspace entity ID resolution', () => {
  it('maps a canonical ecosystem organization ID back to the active diagnostic center entity ID', () => {
    expect(resolveDiagnosticWorkspaceEntityId({
      isOwnWorkspace: true,
      legacyScopeId: 'center-legacy-1',
      requestedEntityId: 'organization-canonical-1',
    })).toBe('center-legacy-1');
  });

  it('preserves a legacy entity ID when older links still use it', () => {
    expect(resolveDiagnosticWorkspaceEntityId({
      isOwnWorkspace: true,
      legacyScopeId: 'center-legacy-1',
      requestedEntityId: 'center-legacy-1',
    })).toBe('center-legacy-1');
  });

  it('keeps the explicitly selected catalogue entity for a platform administrator', () => {
    expect(resolveDiagnosticWorkspaceEntityId({
      isOwnWorkspace: false,
      legacyScopeId: 'ignored-active-entity',
      requestedEntityId: 'selected-center-2',
    })).toBe('selected-center-2');
  });

  it('fails closed to an empty entity ID when there is no selection', () => {
    expect(resolveDiagnosticWorkspaceEntityId({
      isOwnWorkspace: false,
      requestedEntityId: null,
    })).toBe('');
  });
});
