# DentVision Ecosystem Support & Operations Model

**Status:** PROPOSED DESIGN — not proof of implementation
**Purpose:** one auditable operating model for support, incidents, requests, service health and release readiness across every DentVision participant type.

## 1. Product rule
Support is a shared platform capability, not a clinic-only module and not a collection of disconnected admin pages. Reuse canonical Identity, Active Workspace, Organization, Branch, Role, Permission, Data Scope, Audit, Notification and Finance foundations. Do not create a second user, organization, role or ticket identity model.
The interface should answer: What needs attention? Who owns it? What is the next action? What is blocked? What evidence proves resolution?

## 2. Role-scoped views
- End user/customer: report a problem, track status, add safe attachments, see next update, reopen with reason.
- Workspace owner/admin: manage their own members' requests, notices and configuration; never see other tenants.
- Frontline support: triage, classify, request safe diagnostics, assign owner, link duplicates, use approved templates and escalate.
- Domain specialist: resolve assigned cases within authorized clinic, diagnostics, laboratory, supplier, marketplace, Academy, finance, identity, mobile or integration scope.
- Incident commander/on-call: coordinate impact, timeline, mitigation, updates and post-incident review.
- Platform operator/superadmin: cross-tenant overview only through explicit audited privilege; operator status does not automatically grant access to clinical content.
- Engineering/release manager: connect defects to repository issues, PRs, CI runs, releases, rollback and verification evidence.
- Auditor/compliance: read-only scoped access to event history and policy evidence.
Authorization must be enforced server-side on every operation. Hiding a button or route is not authorization. Impersonation and patient-record access are not default support capabilities.

## 3. Unified case lifecycle
New → Acknowledged → Triaged → In progress → Waiting for requester / Waiting for partner / Blocked → Resolved → Verified → Closed.
- Reopening requires a reason and preserves history.
- Blocked requires blocker type, owner and next review time.
- Waiting may pause a resolution clock only under an approved policy; elapsed time remains visible.
- Resolution requires a resolution code, user-facing summary and verification evidence. Security, clinical and financial incidents need appropriate audit and approval.
- Duplicates link to a canonical case but retain reporter, tenant, timestamps and notification history.
- A message sent or status changed alone does not prove resolution.

## 4. Case categories
1. Identity, access, workspace and membership; 2. product defect/workflow; 3. clinical safety/patient-data integrity; 4. privacy/security; 5. payments/billing/refunds/reconciliation; 6. diagnostics and labs; 7. marketplace/supplier/orders; 8. Academy; 9. mobile/offline/sync; 10. availability/performance/integrations; 11. onboarding/how-to; 12. feature request/feedback.
Use one primary category plus optional tags; avoid unbounded free-form taxonomy.

## 5. Severity and service targets
Severity depends on impact, scope and urgency, not customer status alone. These are proposed targets requiring owner approval before production enforcement:
- S0 Critical: active patient-safety risk, confirmed cross-tenant exposure, active compromise, widespread outage or financial-integrity incident. Page on-call immediately; acknowledge within 5 minutes; coordinate continuously until contained.
- S1 High: core workflow unavailable across organizations, data integrity at risk or broad payment failure. Acknowledge within 15 minutes during covered hours; update at least every 30 minutes.
- S2 Normal: one organization/role materially blocked without a workaround. Acknowledge within 4 business hours; update each business day.
- S3 Low/guidance: question, minor issue with workaround or feature request. Acknowledge within 1 business day; provide next step or review date.
Publish coverage hours, timezone, holidays and target-versus-guarantee wording before enabling SLA timers. Clinical-safety and security reports bypass ordinary queues.

## 6. Incident management
An incident is a case with multi-user/tenant impact, safety/security/financial risk or a need for coordinated mitigation. Record severity, commander, technical lead, communications owner, affected domains and time window, minimum-necessary impact data, detection time, known/unknown facts, timeline, mitigation, rollback trigger, customer-update cadence, recovery signals, data-integrity checks and linked corrective actions with owners/due dates.
Never put credentials, tokens, payment secrets, full patient records or raw PHI in tickets, logs, notification previews or incident titles. Link to access-controlled evidence instead.

## 7. One operations dashboard
Default cards: new/unassigned; overdue acknowledgement; breached targets; active S0/S1; next update due; cases by domain/severity/tenant impact/owner; blocked cases and age; reopen rate; median first response and resolution; backlog age; incoming-versus-resolved trend; recurring defects/release regressions; service health/maintenance; unresolved security, clinical-safety and data-integrity actions.
Every metric needs a definition, time range, timezone, source query and last-updated timestamp. Drill-down preserves scope. Show stale/error states instead of silently displaying misleading numbers.

## 8. Ownership and escalation
Every active case has exactly one accountable owner and a next action. Collaboration does not remove accountability. Escalation path: frontline → domain specialist → on-call/incident commander → engineering or security/clinical lead → product owner/executive decision.
Escalate on severity, overdue acknowledgement, missing owner, repeated reopen, blocked duration or linked production regression. Record trigger, previous/new owner, timestamp and reason. Name primary and backup owners before automated paging.

## 9. Knowledge and self-service
Convert recurring resolutions into reviewed articles, onboarding checklists and contextual help. Articles have domain, audience/role, product version, owner and review date. Suggest relevant articles without blocking human escalation. Version and localize templates; never ask users for passwords, tokens or full patient charts. Route stale or low-confidence articles for review.

## 10. Privacy, security and audit
- Enforce tenant, organization, branch, role and data-scope checks on reads, writes, search, exports and attachment downloads.
- Keep immutable event history for assignment, severity, status, ownership, SLA clock, restricted-evidence access, exports and privileged actions.
- Minimize PHI in support telemetry and notifications; scan uploads and define retention.
- Restrict clinical evidence to specifically authorized staff with reason and time-bounded access; break-glass access requires audit and review.
- Keep platform payment disputes separate from clinic cashier/manual confirmation.
- Rate-limit public intake, protect against malicious uploads and avoid leaking whether another tenant/user exists.
- Define retention, deletion, legal hold and jurisdictional requirements before launch.

## 11. Integrations and automation
Reuse IAM/workspace context, notification service, audit log, redacted observability references, GitHub/CI/deployment references, status notices, opaque billing references and knowledge base. Do not duplicate these systems.
AI may classify, summarize, suggest duplicates, draft responses and recommend owners. A human approves external communication, severity reduction, S0/S1 closure, access grants, refunds, clinical actions and destructive operations. AI output must cite evidence and remain within the requester's authorized data scope.

## 12. Implementation ledger
Do not mark a capability implemented because a route, model, document or screen exists. Track statuses and evidence in the existing DENTVISION_EXECUTION_PLAN.md and DENTVISION_EXECUTION_LOG.md; do not create a competing roadmap.

| ID | Capability | Initial status | Evidence required for DONE |
|---|---|---|---|
| SUP-01 | Inventory existing support, feedback, incident and admin capabilities | NOT VERIFIED | repository paths, schema/route map and tests |
| SUP-02 | Tenant-scoped lifecycle and audit history | NOT VERIFIED | API/DB and transition tests |
| SUP-03 | Server-side role/domain permissions and cross-tenant denial | NOT VERIFIED | positive and negative RBAC/IDOR tests |
| SUP-04 | Severity, service hours and SLA clocks | PROPOSED | approved policy and timezone/waiting/holiday tests |
| SUP-05 | Incident commander, timeline, updates and postmortem | NOT VERIFIED | end-to-end incident drill |
| SUP-06 | Assignment, backup ownership and escalation | NOT VERIFIED | routing, timeout and delivery tests |
| SUP-07 | Safe attachments, redaction and restricted clinical evidence | NOT VERIFIED | upload/security tests, PHI review and access audit |
| SUP-08 | Dashboard with defined/reconciled metrics | PROPOSED | metric definitions and stale/error states |
| SUP-09 | Knowledge base and contextual help | NOT VERIFIED | search, permission, versioning and review tests |
| SUP-10 | Notifications, status notices and deduplication | NOT VERIFIED | delivery/retry/idempotency tests and PHI-safe payload review |
| SUP-11 | GitHub/CI/deployment/observability links | PROPOSED | traceable defect-to-release drill with no secrets exposed |
| SUP-12 | AI-assisted triage with evidence and human approval | PROPOSED | role-scope and prompt-injection tests; no autonomous high-risk action |
| SUP-13 | Mobile intake, offline behavior and accessibility | NOT VERIFIED | mobile E2E, accessibility and offline/retry tests |
| SUP-14 | Retention, deletion, export and compliance | NOT VERIFIED | approved policy, audit evidence and lifecycle tests |
| SUP-15 | Service ownership, runbooks, on-call and recovery | NOT VERIFIED | named primary/backup owners and successful tabletop/restore drill |

NOT VERIFIED means this design task has not yet collected repository/runtime evidence; it does not assert that no code exists. PROPOSED means owner approval is needed. No item is DONE at document creation.

## 13. Delivery sequence
**A — Inventory (read-only):** map models, routes, screens, notification events, IAM, logs and tests. Find canonical implementations before building anything.
**B — Safety foundation:** tenant scope, immutable audit, restricted evidence, severity escalation, owner/next-action invariants and regression tests.
**C — Operational MVP:** intake, triage, assignment, lifecycle, safe replies, search, notifications, SLA visibility and backlog dashboard.
**D — Incident readiness:** coordination, status updates, runbooks, postmortems and drills.
**E — Ecosystem parity:** test clinic, diagnostic center, medical lab, dental lab, supplier, lecturer/student, buyer/patient and platform operations contexts; include mobile and accessibility.
**F — Automation:** knowledge suggestions and AI triage only after permission, redaction, audit and human-approval gates pass.

Release acceptance: every SUP item has status, owner and evidence link in the existing plan/log; cross-tenant, privilege-escalation, PHI-leakage and attachment-security tests pass; S0/S1 tabletop proves alerting, ownership, mitigation, recovery verification and postmortem; dashboard metrics reconcile with source records; mobile, accessibility, reliability and performance gates pass; no unsupported SLA/availability/implementation claims.

## 14. Immediate next action
Run Stage A against exact main and the active feature branch. Trace schema → API → IAM → UI → notifications → tests. Update the existing execution plan/log with evidence-backed statuses. Do not build a parallel ticket system unless inventory proves a real gap.

## 15. Super Admin and support team operating runbook

**Purpose:** a staff member must be able to answer four questions on every contact: who is asking, what part of DentVision is affected, what action is safe within their role, and who owns the next step. This runbook describes the implemented first-stage controls and the remaining gaps; it is not a claim that every control plane capability is complete.

### 15.1 Role boundaries

| Role | What the role is responsible for | What it must not do by default |
|---|---|---|
| Super Admin | Platform governance, organization/account lifecycle, approved partner onboarding, platform-wide financial and operational oversight, incident ownership, support staffing and escalation | Share a Super Admin login; use ordinary support accounts for platform administration; inspect patient records merely to answer a ticket; bypass payment, clinical, privacy or release approvals |
| Support employee (`SUPPORT`) | Receive and triage tickets, ask safe diagnostic questions, reply, change ticket status/priority, take accountable ownership and escalate | Open clinical records, run clinic finance actions, change roles/permissions, access platform finance/BI or administer organizations; request passwords, OTPs, API keys, IIN or unredacted patient data |
| Domain owner / specialist | Resolve a problem in the assigned domain using their existing authorized workspace and approved evidence | Use support as a route around organization/branch permissions or perform clinical/financial actions outside their role |
| Security / privacy owner | Investigate account compromise, suspected PHI disclosure, tenant isolation, suspicious sessions and data exposure | Let a routine support queue delay immediate containment or ask staff to copy secrets/PHI into tickets |
| Finance owner | Investigate payment state, reconciliation and refund eligibility using controlled financial workflows | Let frontline support promise, initiate or confirm a refund outside the approved finance workflow |
| Engineering / release owner | Reproduce defects, trace exact build/commit, validate fix and rollback readiness | Treat an unverified workaround as a completed fix or ask support to modify production data directly |

The current `SUPPORT` permission matrix is intentionally empty for clinic/platform data modules. The ticket center is separately authorized by the support API for authenticated `SUPPORT` and `SUPERADMIN` identities. This is intentional: ticket work must not depend on patient, billing, analytics or BI permissions.

**Current ticket boundary:** `SUPERADMIN` can read all cases. A `SUPPORT` employee can read unassigned cases (the shared triage queue) and cases assigned to their own account. Once a case is assigned to another employee, its detail, messages and mutations are denied to other Support accounts. Requesters continue to see only their own cases. This scope is enforced server-side on the queue, detail, reply and update endpoints. Unassigned cases are visible to every Support employee so that the queue can be triaged; do not put restricted evidence in an unassigned case. Domain/team-specific queue membership is not yet implemented.

### 15.2 Creating and removing a support employee

1. Sign in with the named Super Admin account; do not share that account or its recovery channel.
2. Open **Platform administration → Support**. This screen manages support staff accounts; **Support queue** opens the customer case workflow separately.
3. Select **Add employee** and enter the employee's real work name and unique work email. The server rejects missing/invalid email and duplicate email.
4. Create the account with the `SUPPORT` role only. The backend generates a high-entropy temporary password; the UI displays it once after successful creation. Deliver it through a separate approved secure channel. Never paste it into the customer's ticket, a shared channel or a bulk email.
5. The employee signs in using their own identity. Super Admin should confirm that the account can open Help & Support and the queue, and cannot open admin, patient, clinical, finance or platform BI workflows.
6. For removal, first reassign every non-closed ticket owned by that employee. The delete endpoint returns a conflict while open tickets remain assigned. Then remove the account and verify it no longer authenticates.

Do not create a helper as `SUPERADMIN`. The ordinary user-create endpoint rejects this role; production Super Admin provisioning is a separate protected bootstrap procedure. Do not give a helper another employee's credentials.

**Hardening still required:** mandatory first-login password replacement, enforced MFA/passkeys for privileged staff, account invite/activation instead of showing a bootstrap password, and explicit offboarding/session-revocation verification are not yet implemented as a complete Super Admin workflow. The temporary password is shown once in the creation response/UI, but there is no enforced first-login rotation in this slice. Plan these before broad production staffing.

### 15.3 Frontline support — standard customer-contact sequence

For every ticket, follow this sequence:

1. **Identify safely.** Use the authenticated DentVision account and the context already attached to the request. Confirm the organization/workspace and the affected role. Never ask the user to send their password, OTP, session cookie, recovery code or API token.
2. **Understand impact.** Ask which workflow stopped, how many users/locations are affected, when it started, whether it is reproducible and whether a safe workaround exists. Do not infer severity from customer status or tone alone.
3. **Classify.** Choose the closest existing category: Account, Access, Workflow, Billing, Bug, Security or Other. Use the category guidance in the ticket detail as a checklist, not as proof that the issue is resolved.
4. **Set priority.** Use Urgent for suspected compromise, PHI/cross-tenant exposure, patient-safety risk, data-integrity or financial-integrity incident, or broad outage. Use High when a core workflow is blocked and no safe workaround exists. Normal is a limited degradation with a workaround. Low is guidance or a minor defect. Security and clinical-safety concerns go directly to the responsible on-call owner; do not wait for routine queue order.
5. **Assign one owner.** Set one named accountable support employee. Collaboration is allowed, but one person remains responsible for the next update. For a specialist issue, keep the support owner and hand off to the appropriate domain owner/on-call through the approved escalation channel.
6. **Reply with a concrete next step.** Acknowledge the impact, state what is known and unknown, say who owns the investigation, and state when or under what condition the next update will be provided. Do not invent an ETA, claim that a fix is deployed, or promise a financial/clinical outcome.
7. **Keep the status accurate.** Use In Progress while investigating; Waiting for User only when a specific safe answer is required; Resolved only when a fix or safe resolution has been verified; Closed only after the applicable confirmation/closure policy. Reopen when the issue recurs and preserve the original history.
8. **Close the loop.** Explain what changed, how the customer can verify the result, and where to continue if the problem returns. Capture a sanitized root cause or link to the engineering/incident record when available.

### 15.4 Category playbooks and hand-off

| Category | Frontline questions / safe evidence | Owner when frontline cannot resolve |
|---|---|---|
| Account | Account email, approximate time, sign-in method, exact safe error text; never ask for a password or reset token | Identity / account operations |
| Access | Organization/workspace, user role, target screen/action, exact denial text; do not request borrowed access | Organization IAM owner; platform security if privilege escalation is suspected |
| Workflow | Screen, steps, expected versus actual behavior, device/browser/app version, approximate time; sanitized screenshot only | Owner of the product domain (clinic, diagnostic center, medical/dental lab, supplier, academy, employer) |
| Billing | Safe payment/reference ID and displayed status; no card data or bank credentials | Finance / reconciliation owner |
| Bug | Reproduction steps, app version, device/browser, time window and redacted evidence | Engineering / release owner |
| Security | Minimal facts, affected identity/organization, time window and safe evidence reference; do not investigate by probing other tenants | Security/privacy owner immediately; incident commander where impact is broad |
| Other | Clarify the affected participant type, business goal, impact and next action | Product owner or relevant domain owner |

Clinical content must be handled only in the protected clinical workflow by appropriately authorized staff. Support must not ask for patient name, IIN, diagnosis, chart screenshot, radiograph, clinical note or medical document in the ticket. Use a non-identifying reference and a restricted evidence process only when that process exists and access has been approved.

### 15.5 Super Admin daily operating loop

**Start of shift:** review the platform dashboard, support queue, unresolved urgent/high cases, service/quality/operations signals, pending partner verification and release blockers. Check the freshness/source of each metric. A blank or stale panel is unknown, not healthy.

**During the day:** make sure every active case has an accountable owner and next action; escalate urgent/high incidents; watch for repeated cases indicating a systemic defect; route partner onboarding, finance, clinical safety and privacy to their respective owners; track engineering fixes by exact PR/commit and required CI gates.

**Before a privileged change:** verify the target organization/account and the requested outcome; use least privilege; check whether the operation is reversible; ensure an audit event is recorded; use the established domain workflow rather than a direct database change. For deletion or account removal, verify dependencies and assigned open cases first.

**End of shift:** hand off unresolved cases with current impact, known/unknown facts, owner, next action and next-update expectation. Do not hand off credentials or copy sensitive customer/clinical payloads into a general chat.

### 15.6 Non-negotiable escalation rules

- **Suspected account compromise, unauthorized access, cross-tenant exposure or PHI leakage:** stop normal troubleshooting, preserve minimal evidence, notify Security/Privacy immediately and follow the incident process.
- **Patient-safety or unsafe clinical output:** escalate to the named clinical safety owner immediately. Support must not validate or alter the clinical decision.
- **Payment/refund/settlement discrepancy:** send to Finance with a safe transaction reference. Support cannot promise or execute a refund.
- **Broad outage or repeated failures across organizations:** escalate to the incident commander/on-call and Engineering/Operations; customer communication must follow the approved incident owner.
- **Release regression:** link the exact failing commit/CI run and affected workflow; do not close the case solely because a preview deployment exists.

### 15.7 Implemented controls versus remaining controls

| Control | Current evidence-backed state | Remaining gap |
|---|---|---|
| Support role least privilege | Implemented in backend role matrix; platform Support no longer inherits legacy platform PersonRole grants | Re-run exact-HEAD IAM tests and review every support-only endpoint |
| Customer ticket ownership | Requesters read only their own tickets; Support reads unassigned and own-assigned cases; Super Admin reads all; replies/updates/detail follow the same assignee boundary | Unassigned cases remain visible to all Support staff; team/domain-specific assignment groups are not implemented |
| Queue workflow | Search, status/priority updates, staff assignment, category guidance and support-only playbook are present | Pagination UI, explicit next-update/SLA timer, internal notes and team/domain routing are not complete |
| Support staff onboarding | Super Admin creates a Support account with work email; password is displayed once; audit event written | Secure invitation/activation, mandatory first-login reset, MFA/passkeys and formal deactivation state are not complete |
| Privileged user account protection | Ordinary user API rejects Super Admin creation and blocks Super Admin detail/reset/delete; normal password reset applies password policy, expires sessions and audits | Step-up authentication, dual control for high-impact actions and dedicated privileged-account lifecycle UI remain |
| Account removal | Super Admin support delete is blocked while non-closed assigned cases exist; user delete relies on UserSession cascade | Add explicit offboarding workflow and verification that all related grants/tokens are invalidated |
| Incident operations | Guidance and escalation instructions exist in the support UI/documentation | Incident record/timeline, paging/on-call integration, SLA clocks, postmortem and recovery evidence remain incomplete |

This table is not a production security certification. Exact-HEAD CI, route-level negative authorization tests, MFA/step-up authentication, session/offboarding validation and per-ticket authorization remain required before describing the platform support control plane as complete.


## 16. Privileged staff controls and delegated platform roles

### 16.1 Super Admin account and recovery boundaries

- Keep the Super Admin identity individual and named. Never share one Super Admin login among support or operations staff.
- The ordinary user-management endpoint rejects `SUPERADMIN` creation and does not expose Super Admin account detail, password reset or deletion. Production bootstrap remains a separate protected deployment/credential procedure.
- Routine console actions must not permanently erase a clinic. The clinic DELETE endpoint is blocked and audited. For immediate containment, use the existing suspend/activate control; a future archive/erasure workflow must include legal retention, finance reconciliation, clinical-record retention, export/restore evidence and dual approval.
- A Super Admin can revoke every active session of an individual Support employee from **Platform administration → Support → End all sessions**. This action is audited and invalidates existing login sessions without deleting the account or its ticket history. It does not disable the account or change its password. For suspected credential compromise, revoke sessions, reset the employee password using the approved flow and escalate to Security.
- Resetting a normal user's password through the admin API enforces the shared password policy, revokes active sessions and writes an audit event. Support employee deletion is blocked while non-closed tickets remain assigned.

### 16.2 Temporary delegation model — not yet available in product

Do not give every helper the wildcard Super Admin role. The current production-ready helper type is `SUPPORT` only. Wider platform delegation requires new explicit platform-scoped roles and matching server-side permission checks before any UI option is exposed.

| Proposed delegated role | Permitted scope (target design) | Explicit exclusions |
|---|---|---|
| Support agent (`SUPPORT`, implemented) | Unassigned triage queue and tickets assigned to that employee; customer replies, status, priority and hand-off | No clinic/patient/clinical/finance/BI/platform-admin data modules; no user/role administration |
| Platform operations observer (planned) | Read-only service health, queue/job state, deployments, incidents and release evidence | No patient/clinical payloads, no payment/refund mutation, no role grants or production data writes |
| Partner verification reviewer (planned) | Assigned partner's submitted legal/verification checklist and required evidence | No unrelated organizations, no patient data, no settlement/refund rights, no approval of own submission |
| Platform finance analyst (planned) | Read-only platform subscription, invoice, reconciliation and payout views | No changing payout destination, initiating/refunding payments or editing financial ledgers |
| Security responder (planned) | Security incidents, audit events, account/session containment and scoped access investigations | No routine clinical-record access, no payment operation and no unrestricted data export |
| Super Admin (privileged) | Platform-wide policy, account lifecycle, partner/tenant governance, escalation and controlled break-glass actions | Must not be a shared support identity; high-impact actions should require step-up authentication and a second approver |

**No planned role in this table may be created as a generic SUPPORT account or assigned by a frontend-only toggle.** Delivery requires a canonical platform-role catalog; scope-bound database assignments; deny-by-default server middleware; route-by-route positive and negative tests; audit of grant/revoke/expiry; MFA/step-up authentication; offboarding/session revocation; and evidence that a role cannot switch into another organization's context. A helper must not be able to grant itself, create another helper, or approve its own privilege elevation.

### 16.3 Customer-response templates

The ticket composer offers category-specific response templates for account, access, workflow, billing, bug, security and other requests. Selecting a template only inserts editable draft text; it never sends automatically. The employee must verify the facts, remove irrelevant requests, name the actual owner/next step and only then send. Templates must not claim that a specialist has received the case, a refund is approved, a fix is deployed, or data is recovered unless that action is confirmed in the canonical system.

### 16.4 Remaining privileged-security gates

Mandatory MFA/passkeys, step-up authentication for high-impact changes, second-person approval for privilege grants and permanent data erasure, forced first-login password rotation, formal account deactivation, domain-team queue routing and an explicit incident/on-call workflow remain release gaps. Do not describe these as implemented. The current session-revocation control is containment for an active SUPPORT account, not a replacement for MFA or a complete staff identity lifecycle.


## 16. Platform Owner and the Super Admin control plane

### 16.1 Separate identities

DentVision distinguishes three identities that must not be merged:

| Identity | Purpose | Default access boundary |
|---|---|---|
| `PLATFORM_OWNER` | Legal/business owner and ultimate platform governor | Platform console, privileged-admin governance, platform-scope audit and platform-level oversight. No automatic clinic membership or patient/clinical access. |
| `SUPERADMIN` | Named day-to-day platform operator | Platform operations: organizations, clinics, partner domains, subscriptions, operational dashboards and support staffing, subject to the existing platform-admin routes. |
| Clinic `OWNER` | Owner of one clinic tenant | Only the clinic and branches granted through that organization's IAM context. This is not the owner of DentVision. |

**Operating recommendation:** the business owner should sign in with a personal `PLATFORM_OWNER` account, not share a Super Admin login. A separate named `SUPERADMIN` account should be used for routine platform operations. Never share either credential. A person who genuinely needs to work inside a clinic must use a separately approved, organization-scoped clinic identity; platform ownership must not silently grant clinical permissions.

### 16.2 Provisioning the first Platform Owner

The first `PLATFORM_OWNER` is created only by the opt-in production bootstrap. It is not available through public registration, Google signup, normal User management or Super Admin onboarding.

Configure these deployment secrets privately in the production service environment before the approved deployment:

- `PLATFORM_OWNER_EMAIL`: the owner's dedicated, secured work email.
- `PLATFORM_OWNER_PASSWORD`: at least 16 characters; use a unique high-entropy password stored in a password manager, never in chat, source code or a ticket.
- `PLATFORM_OWNER_FIRST_NAME` and `PLATFORM_OWNER_LAST_NAME` are optional display-name settings.

The bootstrap creates the owner only when no owner exists. It refuses to promote an existing unrelated account and does not reset or reactivate an existing owner on every deployment. A partial unique database index enforces a single `PLATFORM_OWNER` identity. If the owner email already exists with another role, stop and use a separately reviewed identity-recovery/migration process; do not attempt an in-place role promotion through ordinary admin APIs.

**Important:** merging this PR does not itself create the production owner account. Production creation requires the deployment secrets and approved migration/deploy. Do not send the owner's password through a chat or commit it to GitHub.

### 16.3 Owner-only Super Admin governance

Inside **Platform administration → Владелец → Управление Super Admin**, only `PLATFORM_OWNER` can:

1. Review the named Super Admin operator accounts and their active/disabled status.
2. Create a Super Admin with a real work email and an individual identity.
3. Disable an operator. This sets `isActive=false`, expires all active sessions in the same audited transaction, and blocks both future password/Google login and authenticated/refresh requests.
4. Re-enable an operator. This does not restore old sessions; the person must sign in again.
5. Reset an active Super Admin password. A new one-time high-entropy temporary password is returned once, all active sessions are revoked, and the action is audited.

These endpoints are guarded by `requirePlatformOwner`, not merely by frontend tab visibility. The ordinary User APIs exclude both `PLATFORM_OWNER` and `SUPERADMIN`, and cannot assign either role. A Super Admin cannot list, create, deactivate, reactivate or reset another Super Admin through the governance API, and cannot manage the Platform Owner account.

### 16.4 What Platform Owner can and cannot see

The owner has platform-console access through the dedicated platform middleware and receives explicit IAM grants for platform administration, platform governance, security and platform-scope audit. This is not a wildcard clinic role.

The owner role deliberately does **not** receive the following by default:

- patient, appointment, medical-record, treatment-plan or clinical sign-off permissions;
- clinic-level billing, cashier, payroll or inventory permissions;
- clinic analytics/BI permissions or broad data-export/backup permission;
- the day-to-day frontline support ticket workspace.

The general audit page scopes a Platform Owner to records with `clinicId IS NULL`; it does not silently fall through to an all-tenant clinic audit read. Super Admin retains the existing cross-tenant audit investigation path. The owner's platform-finance console is for platform-level oversight; it is not a right to enter a clinic cashier or alter a clinic's patient invoices.

An owner account should not be added to a clinic's PersonRole/ClinicMember merely to make a menu appear. If clinic-level clinical work is genuinely required, grant a separately reviewed, time-bounded organization/branch role and preserve the platform identity boundary.

### 16.5 Privileged-role controls and remaining work

Implemented in this PR candidate:
- `PLATFORM_OWNER` is a distinct global database role, separate from clinic `OWNER`.
- First-owner bootstrap is explicit, production-only, create-only and environment-configured; redeploy does not rotate its password or reactivate a disabled account.
- A database partial unique index prevents more than one Platform Owner.
- Super Admin provisioning, status and password-reset operations are server-side owner-only endpoints with transactional audit.
- Account disablement is checked on password login, Google login, refresh and every authenticated API request; disablement revokes sessions.
- The generic minimum-role middleware does not let Platform Owner inherit clinic OWNER/DOCTOR/ADMIN access. It must use explicit platform governance middleware.
- Platform Owner's IAM matrix has explicit platform permissions and no patient/clinical permissions. The standard Super Admin remains a separate operational identity.

Not yet production-complete:
- mandatory MFA/passkeys for Platform Owner and Super Admin;
- step-up/re-authentication for deactivation, password reset, financial/tenant-critical changes and data exports;
- enforced first-login rotation of temporary passwords or an email invitation/activation flow;
- two-person approval for high-impact actions and a formal privileged break-glass procedure;
- complete recovery, hardware-key replacement and security incident runbooks for the single owner identity.

Until these controls are implemented and exact-HEAD CI/E2E passes, this is an improved role boundary and account lifecycle, not a full privileged-access-management certification. Keep the release marked NOT READY.
