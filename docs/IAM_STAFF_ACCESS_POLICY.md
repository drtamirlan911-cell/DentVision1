# Employee access policy

## Permission layers

DentVision evaluates three separate layers together:

1. Organization role: the employee's baseline job function, supplied by the existing clinic or partner role registry.
2. Individual exceptions: explicit per-employee ALLOW or DENY records. No record means inherit the role. DENY wins over inherited grants.
3. Data scope: organization, branch membership and assigned-resource ownership. An individual ALLOW does not add branch membership, patient ownership or assignment to a study or order.

This separation is intentional. A receptionist can receive a narrowly scoped right to view a financial summary without being given cashier duties; a technician can be allowed to upload files only for assigned work when the underlying feature enforces assignment scope.

## Access decision

For a request inside an active organization, the backend resolves only that organization's PersonRole assignments and personal overrides. An override is active only while it is not expired. Its scope key is organization:<organizationId>; no override is resolved globally or reused in another organization.

- INHERIT: use permissions from the assigned role or roles.
- ALLOW: add one permission to the role result, subject to the grantor's own authority.
- DENY: remove the permission and block its exact permission check before inherited role/action escalation can satisfy the request.

If the override policy cannot be read after the employee identity has been resolved, enforcement fails closed. The middleware does not silently restore the broader role grant.

## Who can grant access

- Organization owners and authorized staff administrators can manage employee policies within the active organization.
- A grantor can only add a permission they already hold.
- Sensitive module manage, destructive delete, clinical sign-off, audit and backup rights require staff.manage.
- Platform, admin, security and wildcard permissions are not exposed through employee overrides.
- Users cannot change their own rights through this editor. Owner and director accounts are protected; transfer of organization ownership is a separate workflow.
- Assigning or removing a role is distinct from editing personal permissions and requires staff.manage.

## Management workflow

The shared Employee permissions editor is available from staff lists for clinics, diagnostic centres, medical and dental laboratories, suppliers, academies, and employers. The administrator chooses inherit, allow or deny for each permission. The editor shows the source role and effective access. Updates are written in one transaction with an audit event.

The API derives the organization from the authenticated workspace context. A request body cannot select another organization. An override can have an optional expiry and is ignored after that timestamp. The editor also supports a per-permission expiry date and time; leaving it empty keeps the override active until it is changed or revoked.

## Operating rules

- Start with the narrowest suitable role; do not make every employee an administrator.
- Use branch membership to control where an employee can work, not a personal permission toggle.
- Use assigned-resource scope for specialists whose visibility must be restricted to their own cases, orders or studies.
- Grant finance, medical sign-off, staff management, audit and backup permissions only when job duties require them.
- Review temporary grants and revoke access immediately when employment or duties change.
- Removing an employee from the organization remains the primary full revocation path; a personal DENY is not a substitute for offboarding.

## Release acceptance still required

The permission editor and scoped policy are implemented in PR #364. Production acceptance still requires exact-head CI, migration validation and the full RB-035 matrix across organization, role, branch, assigned resource, session, route and mutation. Passing these checks does not by itself close other DentVision release blockers.
