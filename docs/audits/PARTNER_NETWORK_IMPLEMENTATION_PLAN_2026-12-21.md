# Partner Network — implementation plan
Date: 2026-12-21
Repository: `drtamirlan911-cell/DentVision1`
Working PR: #372 (`audit/commercial-readiness-20261219` → `main`)

## Product objective

Build a two-sided, multi-tenant partner network for clinics, diagnostic centres, medical laboratories and dental laboratories. Clinics must be able to discover partners, compare locations and services, and establish scoped relationships. Partners must independently publish their service geography, locations, capabilities and commercial availability, and must be able to generate direct business without clinic referrals.

This is a business network, not an organization-membership shortcut. A user's membership in an organization, a partner's physical/work location, a clinic's hosting consent, and a commercial relationship between two organizations are separate concepts and must remain separate in data and authorization.

## Existing architecture to reuse

- `Organization` remains the canonical tenant identity. Do not create a second organization registry.
- `Branch` remains the operational and billing workspace for an actual organization-owned branch.
- `DiagnosticCenter` and `Laboratory` remain backward-compatible vertical entities linked from `Organization.originalType/originalId`.
- Existing service catalogs remain authoritative: `DiagnosticStudy`, `LaboratoryTest`, `DentalLabService`.
- Existing booking/referral/order flows remain the operational transaction records.
- Existing `/api/branches`, `/api/diagnostics`, `/api/public`, and organization/IAM routes should be extended where they own the concept.
- Existing `/api/partners` is a platform-only Partner Program console (tier/KPI/SLA/campaigns), not the public clinic-partner network. Do not broaden its permissions or repurpose it.

## Target domain model

1. **Organization** — legal/tenant owner.
2. **Branch** — real partner/clinic operating unit; continues to own staff context, branch-scoped access and applicable billing.
3. **PartnerWorkLocation** — public/service-location projection owned by a partner organization. It may reference an owned Branch, or represent a hosted-at-clinic point, a mobile service or a delivery/pickup area without creating a fake billed Branch.
4. **Service catalog and availability** — reuse the three existing vertical service catalogs; add explicit branch/location availability mapping only after validating catalog ownership and vertical type.
5. **PartnerConnection** — independent many-to-many clinic↔partner commercial relationship. Never infer it from Person/PersonRole membership or from the existence of a referral.
6. **ConnectionScope** — exact clinic branches, partner branches/locations and service categories allowed by a relationship.
7. **PartnerAgreement** — versioned terms: price lists/overrides, commission, SLA, payment and delivery rules.
8. **Referral / Booking / DentalLabInquiry / DirectOrder** — transaction records linked to the approved relationship/location when applicable; one-off direct orders remain possible without a permanent connection when the partner enables them.

## Location types and rules

- `OWN_BRANCH`: must reference an active Branch belonging to the owning partner Organization. It is a real workplace and appears only when that branch/location is approved for publication.
- `HOSTED_AT_CLINIC`: the partner requests a work point at a specific clinic and optionally a clinic Branch. It remains private/pending until the host clinic explicitly accepts; partner ownership does not grant access to the clinic's staff, patients or rooms.
- `MOBILE_SERVICE`: service radius/city coverage; not a physical branch and must not count toward branch subscription billing.
- `DELIVERY_AREA` / `PICKUP_POINT`: geography/logistics information, not an organization branch. Exact production address may remain private.
- Coordinates must be validated as a latitude/longitude pair with legal ranges. Address and phone visibility are separately controlled.
- Public directory results must include only active, non-archived organizations and locations explicitly verified/published; hosted points additionally require host approval.
- A public profile may expose only approved business data. Never return BIN/legal/bank credentials, private notes, employee rosters, patient/PHI data, internal IDs that are not required, or unapproved locations.

## Partner discovery experience

Clinic workspace:
- Partner directory with type, city/area, distance, service, availability, turnaround, public price/range and verified-status filters.
- Map/list results and partner profile with service locations, per-location availability, service catalogue and contact/terms.
- Separate sections for My Partners, Incoming/Outgoing Invitations, Requests and Agreements.
- A clinic may connect to many partners; a partner may connect to many clinics.
- Clinic-originated and partner-originated invitations must both be supported.

Partner workspace:
- Organization profile and independently managed work locations.
- Service catalog and per-location availability.
- Service area, mobile coverage, pickup/delivery options and working hours.
- Incoming/outgoing relationship requests, connected clinics, scoped terms and order channels.
- Direct business remains independent from clinic referrals.

## Relationship lifecycle

`DRAFT → REQUESTED → ACCEPTED → ACTIVE → PAUSED / TERMINATED`, with explicit `REJECTED` and `EXPIRED` outcomes. Both sides can see request history. A connection is activated only after required approvals and agreement acceptance. Revocation blocks new access/operations in the scoped relationship but never deletes historical transactions, audit evidence or financial ledger rows.

## Security invariants

- Exact canonical Organization IDs are authoritative; legacy entity IDs are accepted only through an explicit, unambiguous resolver.
- All mutations verify active membership and effective scoped permission, including personal DENY overrides.
- Branch membership and work-location permission are revalidated on every operation; JWT branch claims are hints, not permanent grants.
- Host clinic consent is independent from partner authorization.
- A clinic cannot discover private/non-published partner records, access partner staff, or read partner-wide operational/financial data.
- A partner cannot read clinic patients or clinical detail merely because a connection exists; only scoped authorized referral/order payloads are available.
- Disconnecting a partner does not erase existing referrals, orders, results, payments or immutable finance snapshots.
- Public listing and public booking must fail closed on missing verification, organization archival, location archival or host-consent revocation.

## Delivery sequence

### Block 0 — architecture and compatibility audit
- Inventory existing organization/branch/legacy entity relations, service catalogs, direct-order flows, invitation routes and permissions.
- Document canonical-vs-legacy ID boundaries and migration compatibility.
- Do not create parallel organization, member, branch or service catalog tables.

### Block 1 — partner service geography and work locations
- Introduce explicit work-location types, validation, host-consent lifecycle, publication/verification status and geo fields.
- Add partner-side CRUD, host-side accept/reject, and safe public projection.
- Reuse Branch for a partner's true owned branch; never create a fake Branch for mobile/delivery areas.
- Add tests for ownership, cross-tenant denial, lat/lng validation, publication gating and host revocation.

### Block 2 — service catalog availability
- Map existing DiagnosticStudy, LaboratoryTest and DentalLabService rows to partner branches/work locations.
- Validate that each service belongs to the same canonical partner organization/legacy entity.
- Add city/type/service/distance/availability filters and list/map directory endpoints.

### Block 3 — two-sided partner connections
- Add many-to-many connection lifecycle, invitations, duplicate prevention, idempotency, review history and audit.
- Add clinic and partner UI for incoming/outgoing requests and My Partners.
- Scope the relationship to exact branches/locations and categories; separate staff membership from commercial connection.

### Block 4 — agreements and transactions
- Add versioned agreement terms, SLA, prices, commission and fulfillment/delivery rules.
- Link referrals, diagnostic bookings and dental-lab orders to selected partner location and connection where relevant.
- Preserve one-off/direct customer flows where partner policy permits.

### Block 5 — commercial workflows and analytics
- Integrate partner agreements with RB-035 finance ledger, payout, refunds, reconciliation and period closes.
- Report clinic-level and partner-level performance without cross-tenant data leakage.

### Block 6 — acceptance and release hardening
- End-to-end clinic→partner and partner→clinic journeys across all three partner verticals.
- Exercise retries, concurrent invitations, branch reassignment, location archive, host revocation, connection suspension and recovery.
- Verify UI/mobile layouts and role × route × tenant × branch authorization.
- No production database or deployment mutation during isolated implementation.

## Acceptance scenarios

1. One clinic connects to multiple diagnostic centres, medical labs and dental labs.
2. One partner serves many clinics and maintains a separate staff/branch/work-location structure.
3. A verified owned branch appears in discovery only after publication approval.
4. A hosted-at-clinic point is invisible until the clinic host approves it, and becomes unavailable if consent is withdrawn.
5. Mobile and delivery areas do not create billable operational branches.
6. Search filters by service and geography and returns only active/verified/published records.
7. A user who belongs to two tenants cannot change a work location in the inactive/foreign tenant.
8. Revoking a connection prevents new scoped access while preserving historical referrals, orders and finance evidence.
9. Dental-lab direct orders and partner walk-in/direct acquisition remain functional without a clinic referral.
10. A platform Super Admin retains the existing governance role; no platform/tenant role is reassigned as part of partner-network work.

## Current implementation checkpoint

- PR #372 remains the only working PR; keep it open and do not write directly to `main`.
- Preserve merged PR #355 and `backup/pr355-preserve-20261212`.
- First implementation batch is limited to explicit partner work locations and location authorization; service mapping and partner connections follow in later blocks.
- Do not run migrations against Production. Any schema change requires migration review and isolated sanitized staging acceptance before commercial release.
