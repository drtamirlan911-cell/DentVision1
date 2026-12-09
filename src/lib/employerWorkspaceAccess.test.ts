import { describe, expect, it } from 'vitest';
import { resolveEmployerWorkspaceAccess } from './employerWorkspaceAccess';

describe('employer workspace UI access', () => {
  it('keeps verified employers with jobs.write on their hiring controls', () => {
    expect(resolveEmployerWorkspaceAccess(true, true)).toEqual({
      canManageHiring: true,
      canPublishVacancies: true,
      canSearchCandidates: true,
    });
  });

  it('does not show write controls to a viewer even when the organization is verified', () => {
    expect(resolveEmployerWorkspaceAccess(false, true)).toEqual({
      canManageHiring: false,
      canPublishVacancies: false,
      canSearchCandidates: false,
    });
  });

  it('allows a recruiter to manage existing hiring while verification still blocks publication and resume search', () => {
    expect(resolveEmployerWorkspaceAccess(true, false)).toEqual({
      canManageHiring: true,
      canPublishVacancies: false,
      canSearchCandidates: false,
    });
  });
});
