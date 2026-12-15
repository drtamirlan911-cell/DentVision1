import { describe, expect, it } from 'vitest';
import { isEmployerOwnerWorkspaceRole, resolveEmployerWorkspaceAccess } from './employerWorkspaceAccess';

describe('employer workspace UI access', () => {
  it('gives a verified owner/recruiter read, write, publication and invitation access', () => {
    expect(resolveEmployerWorkspaceAccess(true, true, true)).toEqual({
      canManageHiring: true,
      canPublishVacancies: true,
      canSearchCandidates: true,
      canInviteCandidates: true,
    });
  });

  it('lets a verified read-only viewer search resumes but not mutate hiring data', () => {
    expect(resolveEmployerWorkspaceAccess(true, false, true)).toEqual({
      canManageHiring: false,
      canPublishVacancies: false,
      canSearchCandidates: true,
      canInviteCandidates: false,
    });
  });

  it('lets a recruiter manage the existing hiring pipeline while legal verification blocks publication and resume search', () => {
    expect(resolveEmployerWorkspaceAccess(true, true, false)).toEqual({
      canManageHiring: true,
      canPublishVacancies: false,
      canSearchCandidates: false,
      canInviteCandidates: false,
    });
  });

  it('does not expose resume search to a read-only viewer before organization verification', () => {
    expect(resolveEmployerWorkspaceAccess(true, false, false)).toEqual({
      canManageHiring: false,
      canPublishVacancies: false,
      canSearchCandidates: false,
      canInviteCandidates: false,
    });
  });
});


describe('employer owner role aliases', () => {
  it.each(['employer_owner', 'employer.owner'])('recognizes scoped owner role %s', (role) => {
    expect(isEmployerOwnerWorkspaceRole(role)).toBe(true)
  })

  it.each(['employer_recruiter', 'employer.recruiter', 'employer_viewer', 'employer.viewer', 'recruiter'])('does not grant owner-only team entry to %s', (role) => {
    expect(isEmployerOwnerWorkspaceRole(role)).toBe(false)
  })
})
