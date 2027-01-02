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


---

## Implementation progress — 2026-12-21

### Implemented in PR #372

1. **Partner work locations and geography**
   - Added `PartnerWorkLocation` as a service/discovery layer over existing `Organization` and `Branch`; mobile, delivery, pickup and hosted points do not create billable Branch rows.
   - Added owner-managed location create/edit/submit/archive flows, platform publication review, public address/contact privacy flags, coordinate validation and city/coverage data.
   - Hosted-at-clinic locations require explicit consent from the host clinic; approval can be revoked, which suspends directory publication. A rejected/revoked request can be resubmitted by the partner.

2. **Partner directory and clinic opt-in**
   - Added authenticated partner directory with city, category, service name/id, partner type and distance filters.
   - Only verified live work locations and active organization/branch references are exposed.
   - Exact address, phone and coordinates are independently hidden unless explicitly made public.
   - Clinics can opt in/out of the partner-facing clinic directory; clinic contacts and exact addresses are not exposed by this discovery endpoint.

3. **Bilateral partner relationships**
   - Added a unique many-to-many Clinic ↔ DiagnosticCenter/Laboratory commercial relationship with invitation, receiver-only accept/reject, pause/resume/terminate transitions, audit events and concurrency guards.
   - Added branch, location and category scopes. Scope changes are proposals and require acceptance by the counterparty.
   - Added scope-options endpoint and UI in both clinic and partner workspaces.

4. **Location-specific service availability**
   - Reused existing `DiagnosticStudy`, `LaboratoryTest` and `DentalLabService` catalogs.
   - Added mapping of active catalog services to a partner work location with location-specific price overrides in tiyn and vertical-specific turnaround.
   - Added API and partner workspace editor; clinic search returns the actual published services and prices for each work location.

5. **Versioned commercial agreements**
   - Added draft → submit → counterparty accept/reject → supersede lifecycle, version numbering, event history and KZT terms validation.
   - Agreement terms are returned only to users with effective billing read permission; mutations require effective billing management permission.

6. **Referral assignment guard**
   - New clinic referral assignment to a diagnostic center or medical laboratory now resolves canonical organizations, requires an active PartnerConnection, an approved work location, an active published service mapping, and a matching active branch/location/category scope.
   - The referral stores the exact connection, work location and service mapping IDs. Generic referral updates cannot silently retarget the assigned partner.
   - Existing historical referrals remain nullable/unmodified and do not gain retroactive partner-network links.

### Remaining implementation work before commercial acceptance

- Complete a full exact-HEAD Prisma validation and CI/E2E run; no ancestor CI run is evidence for the current head.
- Finish the clinic referral UI so it selects the connected partner, approved work location and published service mapping and sends those IDs to the new API guard.
- Connect the same network authorization to clinic-originated medical laboratory and dental laboratory order creation paths; preserve partner self-generated/direct customer orders.
- Add integration tests for active connection, paused/terminated relationship, scope revocation, branch deactivation, work-location suspension, service removal, and concurrent scope changes during referral creation.
- Confirm the financial settlement pipeline consumes the versioned agreement and location-specific price rules without rewriting already-created orders.
- Complete the remaining Kazakhstan legal/EDS, payment/fiscal, staging restore, RLS/tenant isolation, PHI and physical-device release gates already tracked in `docs/RELEASE_BLOCKERS.md`.

**Safety boundary:** all work remains on PR #372. Do not merge to `main`, run production migrations, change production records, use PHI, or trigger a production deployment as part of this implementation.


### Referral integration follow-up — 2026-12-21

- Added server-side assignment validation for newly created clinic referrals to diagnostic centers and medical laboratories.
- A referral must resolve to a canonical clinic organization, the exact partner organization, an active bilateral connection, a live approved work location, an active location service mapping, and a matching clinic-branch/location/service-category scope.
- The referral record carries the connection, work-location and service-mapping foreign keys for audit and future financial reconciliation.
- The existing referral form remains compatible when it supplies only the old partner ID and service name: the API auto-resolves the new IDs only when exactly one active scoped work location/service matches. If several match, the API returns an explicit selection-required conflict rather than choosing arbitrarily.
- Generic referral updates cannot retarget an already created referral to another partner. Existing historical records remain unmodified.

## Implementation checkpoint — 2026-12-21 (clinic referral handoff)

- Replaced the clinic referral form's broad centre/laboratory picker with the authenticated partner-network assignment endpoint. The form now offers only active bilateral connections, the selected clinic branch's approved scope, verified partner work locations and currently published service mappings.
- A clinic user selects one concrete partner + location + service. The referral request carries the exact connection, location, mapping and patient/clinic branch IDs; the server repeats all ownership, publication, host-consent, active-connection and scope checks before persistence.
- Assignment options expose the partner's legacy center/lab ID for the existing referral workflow, but no longer let the form choose an arbitrary centre or laboratory outside the agreed network.
- The endpoint now resolves the effective display price in this order: active agreement service-price override, location-level price override, then the current source catalogue price. It also returns the active agreement version for the form's confirmation.
- Referral creation discards any client-supplied agreement or price snapshot, then stores the validated agreement ID/version and price in minor units (tiyn). Existing historical referrals remain NULL; later catalogue or agreement edits do not rewrite the referral's original commercial snapshot.
- Contract tests cover the clinic form's use of the network endpoint, explicit branch/location/service handoff, server-owned snapshot persistence, active agreement version and effective price projection.
- This is implementation work in PR #372 only. It does not deploy migrations or write to production. Exact-HEAD CI and the full browser journey still need to run before merge.

## Implementation checkpoint — 2026-12-21 (dental laboratory discovery)

- Extended clinic assignment-options to return dental-lab services from verified work locations and the active agreement price override in tiyn.
- Replaced the clinic's broad dental-lab selector with one concrete approved-network choice: laboratory, location and published service.
- The independent public/direct B2B intake remains separate; only clinic-originated handoff is gated by the bilateral partner relationship.

## Implementation checkpoint — 2026-12-21 (dental laboratory order handoff)

- Extended the clinic assignment-options endpoint to include dental laboratories and their verified work locations, published dental services, agreement price overrides and exact prices in minor units.
- The clinic selector now exposes only dental labs and services available through the active scope for the order's clinic branch.
- The assignment API rejects requests that omit any relationship identifier and revalidates the branch, active bilateral connection, verified location, host consent, catalogue ownership, active mapping and allowed scope inside the write transaction.
- Clinic-created dental-lab orders persist partner connection/location/service IDs, accepted agreement version and exact price in tiyn. Invoice creation uses this stored amount rather than recalculating from the current catalogue.
- Historical orders remain unassigned with NULL snapshot fields. Independent direct B2B inquiries stay separate and are not forced through a clinic referral connection.
- Added an additive migration and source-contract tests; the migration is committed but has not been applied to any database.

## Implementation checkpoint — 2026-12-21 (agreement commission and referral cash ledger)

- Settlement generation now resolves `commissionBps` from the exact historical `PartnerAgreement` id/version stored on the referral. Later contract versions do not rewrite earlier cases; global tariffs remain the fallback for legacy/no-agreement referrals.
- A signed agreement's percentage is treated as exact per-case commission, including a valid 0 BPS; platform global minimums, caps and volume tiers no longer override a bilateral rate.
- Before settlement, a partner-assigned paid referral must have one matching paid KZT `partner_referral_cash` receipt from that partner. Its exact amount and source are validated before partner economics are booked. Duplicate or missing receipts on newly assigned referrals block settlement instead of creating synthetic ledger rows.
- The partner economics ledger captures referral gross, partner net and platform commission from the same receipt. Existing direct-order sources retain their prior identities; historical unassigned referrals without a Payment row keep the older settlement calculation without an invented payment/ledger source.
- The settlement idempotency lock in partner economics makes retries reuse the same source operation. Zero-commission agreements still credit the partner's full receipt in economics while producing no platform-fee settlement.

## Implementation checkpoint — 2026-12-21 (referral price enforcement)

- Referral acceptance and subsequent status changes now honour the saved bilateral price snapshot. A later workflow transition cannot replace the negotiated amount.
- `mark-paid` and partner-center/laboratory cashier collection apply the saved tiyn amount when omitted and reject a different amount with HTTP 409 `PARTNER_AGREED_PRICE_MISMATCH`.
- Historical referrals without a partner-price snapshot retain their former editable-price flow. Zero-price snapshots are supported in zero-permitted transitions, while cash receipt endpoints still require a positive receipt.
- Settlement commission uses the partner branch id from the original cashier receipt, matching the branch tariff scope used by the ledger posting.

## Implementation checkpoint — 2026-12-21 (final referral cashier guard)

- Fixed the exact-head TypeScript parser failure in the referral mark-paid transaction callback.
- Status transitions now return HTTP 409 when a caller attempts to change a contract-locked referral price, rather than exposing a generic validation error.
- Commission BPS are validated as an integer in the range 0–10000 in the settlement contract reader, economics writer and calculation path. Fractional or out-of-range agreement values fail closed.

## Re-invitation lifecycle alignment — 2026-12-25

- **Defect:** the clinic and partner discovery lists treated every historical relationship as a reason to disable a new invitation. The backend explicitly allows a new request after `REJECTED`, `TERMINATED` or `EXPIRED`, reusing the existing unique clinic/partner pair and preserving the event history.
- **Correction:** `src/components/partner-network/partnerNetworkPresentation.ts` now calculates blocked counterparties from the same lifecycle rule as `partnerConnections.routes.ts`. Only `REQUESTED`, `ACTIVE`, `PAUSED` and unknown statuses block another request; terminal relationships can be re-requested.
- **Coverage:** new unit tests exercise the clinic→partner and partner→clinic lists, all three terminal statuses, and fail-closed handling for an unknown status/missing counterparty.
- **Scope:** UI presentation only; no schema, permission, relationship history, finance, production data or deployment changes. Exact-head frontend lint, unit/lint-test and E2E verification are required before this correction is accepted.
