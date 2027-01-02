export type PlatformOwnerBootstrapDecisionInput = {
  existingUserRole: string | null;
  existingUserIsActive: boolean | null;
  hasPlatformSuperadminBinding: boolean;
  anotherOwnerExists: boolean;
};

export type PlatformOwnerBootstrapDecision =
  | { action: 'create' }
  | { action: 'reuse' }
  | { action: 'skip'; reason: string };

/**
 * Keep the platform owner as a distinct identity from the Super Admin operator.
 * This policy is deliberately fail-closed: the startup bootstrap may create a
 * new owner or reuse an already active, dedicated owner, but never promote,
 * reactivate, or strip roles from an existing account.
 */
export function resolvePlatformOwnerBootstrapDecision(
  input: PlatformOwnerBootstrapDecisionInput,
): PlatformOwnerBootstrapDecision {
  if (input.anotherOwnerExists) {
    return {
      action: 'skip',
      reason: 'A different PLATFORM_OWNER account already exists; ownership must be resolved explicitly.',
    };
  }

  if (!input.existingUserRole) {
    return { action: 'create' };
  }

  if (input.existingUserRole !== 'PLATFORM_OWNER') {
    return {
      action: 'skip',
      reason: 'The configured account already has role ' + input.existingUserRole + '; startup will not convert an existing identity.',
    };
  }

  if (input.existingUserIsActive !== true) {
    return {
      action: 'skip',
      reason: 'The configured PLATFORM_OWNER account is inactive; startup will not reactivate it.',
    };
  }

  if (input.hasPlatformSuperadminBinding) {
    return {
      action: 'skip',
      reason: 'The configured PLATFORM_OWNER account still has a platform-scoped SUPERADMIN assignment; startup will not remove or rewrite it.',
    };
  }

  return { action: 'reuse' };
}
