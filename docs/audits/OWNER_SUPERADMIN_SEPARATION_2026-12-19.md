# Platform Owner / Super Admin separation — operational contract

Date: 2026-12-19  
Repository: drtamirlan911-cell/DentVision1  
Candidate: PR #372, branch audit/commercial-readiness-20261219

## Required identity model

PLATFORM_OWNER and SUPERADMIN are separate platform identities with different operational boundaries. The platform owner account is not the Super Admin operator account and must not inherit the Super Admin permission graph. Super Admin remains a first-class role; it is not removed from the application or from its operator account.

## Startup bootstrap behavior

The production owner bootstrap is allowed to:

- Create a new PLATFORM_OWNER account only when the configured email does not already belong to a user and no other platform owner exists.
- Reuse an existing, active PLATFORM_OWNER account only when it has no platform-scoped SUPERADMIN PersonRole assignment.
- Reconcile the dedicated platform_owner role permissions and create its own platform PersonRole binding.

The bootstrap must not:

- Promote an existing SUPERADMIN, clinic owner, administrator, manager, doctor, assistant, or other existing identity into PLATFORM_OWNER.
- Reactivate an inactive account.
- Delete or rewrite a SUPERADMIN User role or platform PersonRole assignment.
- Silently create a second platform owner when another owner already exists.

A conflict is logged as an explicit bootstrap skip and does not mutate the configured user, existing owner, or Super Admin role assignments. The API startup continues; the owner must be provisioned through the approved account-governance procedure before owner-only operations are accepted.

The reciprocal Super Admin bootstrap already skips an existing PLATFORM_OWNER identity before creating or attaching the Super Admin platform role. A source-contract regression test now protects this ordering and the owner-side non-mutation contract.

## Environment configuration contract

- PLATFORM_OWNER_EMAIL must identify a dedicated owner account and must differ from SUPERADMIN_EMAIL.
- When creating a new account, PLATFORM_OWNER_PASSWORD must be supplied through the deployment secret manager and meet the bootstrap's minimum length.
- Existing accounts are never password-rotated or reactivated by startup.
- Do not paste credentials, password values, access tokens, database URLs, or patient data into issues, commits, logs, or chat.
- Do not change Render Production variables or deploy the candidate as part of code review alone.

## Verification contract

The pure policy tests cover create, safe reuse, SUPERADMIN conflict, tenant-role conflict, inactive owner, existing Super Admin binding, and competing-owner conflict. Script contract tests protect both bootstrap directions: no User.role conversion or Super Admin assignment deletion in the owner bootstrap, and no Super Admin role assignment to a configured PLATFORM_OWNER.

Before closing RB-043:

1. Inspect the Render Production environment variable names and confirm the two email keys are configured for distinct identities; do not disclose their values.
2. Confirm the configured owner is either absent (for controlled creation) or already an active dedicated PLATFORM_OWNER.
3. Verify the Super Admin account remains SUPERADMIN with its platform assignment.
4. Verify the owner can reach only its owner governance surface and is denied Super Admin operator routes; verify Super Admin retains operational governance and is denied owner-only routes.
5. Run the full exact-HEAD CI, Quality Gate, RB-034, role/context E2E and manual login acceptance in a controlled release window.

## Evidence boundary

This is a code and policy correction in the PR #372 candidate. It is not proof that Production environment values are correct, that the correct owner account already exists, or that a production deployment has applied the change. No production account, database row, secret, or deployment was changed while preparing this candidate.

**Release remains NOT READY until RB-043 and all other P0/P1 gates are verified.**



## Role registry preservation

The permission seed continues to define the SUPERADMIN system role with the full platform operator permission graph. A source-contract regression test asserts that the role definition remains included in the seed list. The owner bootstrap does not delete that role or its platform PersonRole assignments.
