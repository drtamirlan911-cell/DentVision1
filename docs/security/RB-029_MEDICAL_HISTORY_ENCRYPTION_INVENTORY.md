## Candidate source update — 2026-11-30 (PR #353; not deployed or executed)

This update supersedes the older "Remaining verified blockers" statement in this inventory about missing key version metadata and the absence of AI thread DELETE. It records candidate source only.

### Versioned field encryption now present in source
- `dentvision-backend/src/lib/fieldEncryption.ts` supports `v2:<keyId>:<nonce>:<tag>:<ciphertext>` AES-256-GCM values with an AAD bound to the key ID.
- Active key material is read from `ENCRYPTION_KEYRING_JSON`; writes select `ENCRYPTION_ACTIVE_KEY_ID`. Readers can retain several key IDs during rotation.
- V2 writes fail closed unless `ENCRYPTION_V2_WRITE_ENABLED=true` and `ENCRYPTION_V2_READERS_DEPLOYED=I_HAVE_DEPLOYED_ALL_V2_READERS`. This is a source/configuration gate, not proof that all deployed readers have been upgraded.
- Legacy V1 field ciphertext remains readable with `ENCRYPTION_KEY` and optional `ENCRYPTION_LEGACY_KEYRING_JSON`. Unknown key IDs, malformed ciphertext and AES-GCM authentication failures fail closed.
- `phi.ts` exposes active-key checks and re-encryption helpers for scalar fields and medical-history envelopes.

### Patient medical history and IIN rotation tooling
- `dentvision-backend/prisma/backfill-medical-history.ts` remains dry-run by default and continues to bind apply-mode to a named target, matching datasource URL, explicit confirmation, and additional production acknowledgement.
- `--rotate-keys` enables versioned-key preflight/apply only when the V2 keyring and all-reader acknowledgement are configured. It inspects `Patient.medicalHistory` and `Patient.iin` ciphertext, validates decryption/round-trips and logs only aggregate counts.
- The bounded write pass uses compare-and-set predicates on the original JSONB history and original IIN ciphertext. It rotates IIN even when medicalHistory is null or already current. Reruns skip values already encrypted with the active key.
- **Critical blind-index invariant:** `Patient.iinHash` remains an HMAC derived from the stable `ENCRYPTION_KEY`. This rotation changes only `Patient.iin` ciphertext, not `iinHash`. Do not rotate `ENCRYPTION_KEY` until a separate dual-version blind-index design and reindex has been approved and tested.
- **No execution evidence:** no database was connected by this work. There are no historical patient/IIN counts, no staging dry-run output, no backfill result, no V2 key deployment and no rollback evidence. The tooling must not be run against staging or production until approved backup/restore, key availability, reader rollout, exception disposition and operator sign-off are recorded.

### Backup export protection — scope, not disaster-recovery proof
- `POST /api/audit/backup` now requires `backup.read` and re-resolves organization-level access and active branches from IAM. Tenant exports use the authenticated clinic and branch allow-list, not a request-body clinic selector.
- Patient-linked visits, teeth, plans, images, documents, invoices, appointments and lab orders are limited to allowed patient/branch scope; branchless legacy items are included only where linked to an allowed patient. Excluded rows are counted by type in the manifest and surfaced as warnings; no silent "complete backup" claim is made.
- The browser encrypts the downloaded envelope with AES-256-GCM and PBKDF2-SHA-256 (600,000 iterations), random salt/IV, and a passphrase that is never sent to the server. The user confirms export rights before data fetch. This protects the exported file; it does not claim all DB columns are encrypted or hide the authenticated API response from the authorized browser session.
- A decryption helper exists, but a complete restore/import workflow, schema compatibility process, isolated restore rehearsal, backup retention/deletion policy and rollback test do not yet exist. **Do not call this a verified backup/restore system.**

### AI thread deletion — previous missing-route note superseded
- Current candidate source has authenticated `DELETE /api/ai/threads/:threadId`.
- `deleteAiThreadAndCreateNext` performs an atomic owner/workspace-scoped delete by exact `id + userId + clinicId`, returns no result for missing/foreign thread, cascades `AIMessage` and creates a new session in the same transaction.
- The client replaces the stored active session ID and clears visible messages only after the server confirms deletion. Lifecycle/store tests cover workspace ownership and replacement; an explicit route contract test now protects auth, scope and 404 behavior.
- This deletes a saved AI chat thread only. It does **not** prove deletion/retention of AI learned memory, patient/clinic conversation records, notifications, audit metadata, provider logs, browser caches or any other derivative data. Those consumers remain in the wider inventory.

### Current decision
RB-029 remains **OPEN / P0**. Required next steps are read-only consumer/schema inventory, approved staging count report, reader rollout confirmation, key/old-key runbook, approved staging dry-run and backfill, exception ledger, verified backup/restore and rollback rehearsal, retention/deletion validation across all derivatives, and formal operator/security sign-off. No historical PHI or secret value may appear in CI logs or this document.

---

### AI thread lifecycle — independent hydrator generation guard — 2026-11-13

- A second frontend hydration path was found in AIConversationSync: it separately reads /api/ai/history and previously called setMessages() without checking the active conversation generation. A response started before a new chat could therefore restore an old transcript after loadConversation() had correctly discarded its own stale response.
- The candidate now shares one generation counter between loadConversation() and AIConversationSync. The component captures the generation before async activation, rechecks after thread creation/history fetch, conditionally commits through the store, and cancels the effect on workspace switch/unmount.
- AIConversationSync.test.tsx reproduces the late /api/ai/history response after a new persisted thread is created. Local full suite: 2,613/2,613 tests across 295 files; focused component test 1/1; exact-new-head GitHub CI/E2E and Codex re-review pending.
- This closes only the frontend transcript hydration race. RB-029 remains OPEN/P0 for the full historical PHI/key/backup/restore/staging scope described below; no database operation or backfill was run.

## Exact-main audit checkpoint — 2026-11-12

This is a source-only review of the current `main` tree. No connected database was queried and no backfill, migration, key change, or production/staging operation was run.

### RB-029 active-workspace scope follow-up — 2026-11-13 (PR #346)

A read-only source review found that partner tokens can retain a legacy `clinicId` for compatibility. Although the context builder recognized non-clinic organizations, some AI routes and the branch resolver still read the raw claim. This could feed an old clinic into few-shot/learning retrieval, deterministic AI context, digital-twin/proactive endpoints, insights, or branch context while a partner workspace is active.

The candidate centralizes the effective clinic scope in `activeAiClinicId()`: guest and partner workspaces resolve to `null`; only a verified clinic context uses its clinic ID. The helper is used for AI tool access, memory/few-shot learning, orchestrator and deterministic context, greeting/briefing, digital twin, proactive context, insights, and audit metadata. Authenticated non-clinic users no longer fall back to `DEMO_CLINIC_ID`. Branch context must match the active organization or active clinic; stale `branchIds` / `assignedBranchId` claims alone cannot reattach a clinic branch.

Regression tests cover partner tokens retaining a legacy clinic ID and clinic branch claims. These are candidate source changes pending exact-head unit, lint, Quality Gate and full E2E. No database, staging, production, PHI backfill, key or deployment operation was performed.

## Candidate follow-up — 2026-11-13 (PR #346; exact-head gates pending)

The current-main AI-learning review identified three cross-workspace context boundaries that were not covered by the previous transcript/memory codec checks:

- AI few-shot retrieval selected positively rated `AIMessage` rows from the active clinic **and** the global/null clinic buckets. Transcript content can contain confidential clinical context. The candidate restricts the query to the exact active clinic and disables retrieval without an active clinic.
- Free-form learned facts and clinic-specific habits could be stored under the shared `__global__` memory scope when no clinic was active; clinic preference loading could then replay legacy global facts/habits. The candidate permits global portability only for generic style preferences, filters historical global items to `source='style'`, and prevents unscoped facts/habits from being persisted.
- The learning path generated a clinic digital-twin block without passing the active organization type into the twin resolver. With no clinic ID, that resolver could fall back to an arbitrary clinic membership. The candidate skips clinic-derived twin generation whenever there is no explicit active clinic.

Regression coverage in PR #346 checks exact-clinic few-shot selection, no-clinic fail-closed behavior, unscoped learning suppression, filtering of historical global facts, and no clinic twin without an active clinic. These are **candidate source changes only** until the final exact-head CI and Quality Gate pass and the PR is merged. They do not count or backfill existing AIMemory/transcript/event rows and do not close retention, deletion, key lifecycle, export, backup/restore or staging evidence requirements.

### AI thread deletion acceptance gap — 2026-11-13

The data-privacy spec requires users to delete an AI thread. The current backend exposes scoped list/read/create routes and memory-fact deletion, but no `DELETE /api/ai/threads/:id` route was found. The web client's `clearConversation()` resets only local Zustand state; it does not delete the persisted `AISession`/cascaded `AIMessage` records, and the stored session ID remains available to `getAiSessionId()`. Therefore the visible “Новый диалог” action is not proof of a deleted server-side thread and may continue using the prior session. Treat user-facing thread deletion, ownership/workspace-scoped server deletion, and new-thread/session-key reset as OPEN until implemented and tested. Do not interpret this as permission to erase regulated clinical records without a retention/legal policy.

### Verified implementation present on main
- Patient collection upsert and PATCH both call `mergePatientMedicalHistory()`, encrypt the complete structured result through `encryptMedicalHistory()`, and use optimistic concurrency (`updatedAt`) before committing the patient row. Collection upsert and PATCH keep Tooth-row synchronization in the same transaction.
- `mergePatientMedicalHistory.test.ts` covers teeth-only partial updates preserving allergies, complaints, chronic diseases and tags; partial history object merges; explicit clear semantics; legacy scalar fail-closed behavior; and invalid roots.
- `teethStore.applyToothFindings()` decrypts and merges the existing history, then conditionally updates by `updatedAt` and mirrors Tooth rows in one transaction. `syncTeeth()` itself only mirrors supplied chart state and does not independently overwrite the Patient JSON history.
- Patient Portal, cross-clinic, AI patient-card, AI transcript and AI memory paths have dedicated codec handling documented above. This does not establish full retention/deletion or downstream-consumer closure.
- The medical-history backfill script defaults to dry-run, requires an explicit matching target for staging writes and stronger confirmation for production, performs a full preflight, refuses unsupported roots, validates encryption round-trips, uses bounded keyset batches, compares the original JSONB value in the UPDATE predicate, and skips already-encrypted values on rerun. Its tests cover command safeguards and classification. The script has not been executed against staging or production.
- `phi.ts` currently encrypts the complete structured history in a V1 envelope using the shared AES-256-GCM field cipher and fails closed for missing production key, malformed envelopes, failed authentication and invalid JSON. Legacy plaintext object reads remain enabled for backfill compatibility.

### Remaining verified blockers (do not mark RB-029 resolved)
1. Ciphertext envelope has no explicit algorithm/key ID metadata or keyring/rotation protocol. Current helper derives a single key from `ENCRYPTION_KEY`; key rotation and mixed-key reads are not implemented or evidenced.
2. Historical Patient plaintext JSON and AIMemory plaintext JSON have not been counted or backfilled on an approved staging database. The script's dry-run and apply controls are source-level safeguards only, not execution evidence.
3. No approved staging snapshot/count report, backup restore rehearsal, rollback evidence, exception-ledger disposition, or production reconciliation exists in the reviewed evidence.
4. The inventory's wider downstream/derivative PHI review, transcript/memory retention/deletion proof, exports/backups, and formal acceptance remain incomplete.
5. The source inventory still needs a complete consumer/serializer/ORM sweep tied to exact test evidence; the presence of a codec call in a route does not prove every reader, export, report or provider boundary is safe.

### Decision
RB-029 remains **OPEN / P0**. Do not run the backfill or change encryption keys until the key lifecycle, approved staging target, backup/restore, rollback, operator approval and exact verification plan are signed off. No clinical payloads, patient identifiers or secret values belong in CI logs or this document.

## Exact-head verification update — 2026-11-08

- AI Admin new-write PHI protections were merged in PR #343 at `6d2d0b4c875f5b915ec7eb92ea6e3a7c12e07455`. Exact-head CI [42465473760](https://github.com/drtamirlan911-cell/DentVision1/actions/runs/42465473760) and Quality Gate [42465473744](https://github.com/drtamirlan911-cell/DentVision1/actions/runs/42465473744) succeeded.
- The merged code encrypts WhatsApp/Instagram webhook payloads before queue persistence and queue error details; encrypts new AI Admin message content, tool-result JSON, and escalation reason/last user message; and decrypts these on worker, conversation-history and escalation-queue read paths. Legacy plaintext text and object-shaped queue JSONB remain readable.
- General AI Admin audit details now retain operational metadata only instead of duplicating message content. Owner escalation notifications are generic. The common AI ActionLog records an error-presence indicator instead of exception text; query/stream and AI Admin worker/orchestrator logs no longer print raw provider exceptions.
- Exact-head test evidence: 2,536 unit tests across 288 files passed; TypeScript, build, frontend/backend lint, core E2E, Browser UX, Mobile Design, Role/Context, Visual Agent, Business Owner, Organization Owner, Playwright CLI, visual release evidence and Quality Gate all passed.
- No Prisma schema/migration changes or historical backfill were performed. No live/staging database query or write, external provider call, secret change, key rotation, backup/restore or deployment was performed.
- `AiAdminSession.externalUserId` remains a searchable external contact identifier. Existing plaintext AI Admin queue/message/escalation/audit and historical `AIActionLog` rows remain uncounted and unbackfilled; safe blind-index/ciphertext design, retention/deletion, key versioning/rotation, old-key handling, backup/restore and approved staging reconciliation remain open. RB-029 remains OPEN / P0.

# RB-029 — Patient.medicalHistory encryption inventory and migration design

## RB-029 source reconciliation — 2026-11-05 (latest)

### New-write controls verified in source
- Patient-clinic conversation body/reason, new AI transcript text/session mirrors, AI Approval params/decision notes and AI Event payload JSONB have application-level encryption on new writes. Diagnostic/patient event payloads and durable notifications are minimized; AI Employee tasks retain source provenance without duplicating raw event payload.
- Personal Agent Activity/AI Approval visibility is tenant-scoped by commit `8ada4be8efb6ed09dba630ca344ef5f7049b5d09`; exact parent HEAD CI [41969627116](https://github.com/drtamirlan911-cell/DentVision1/actions/runs/41969627116) passed the regression tests.
- EventStore derivative fields were a confirmed gap: `markCompleted()` persisted `AIEvent.result` JSON without encryption and `markFailed()` persisted raw `AIEvent.error`. Code commit `3aa6d0f7af24fbbbb5ed49bc7fac0c75fa2f8bfe` encrypts new result JSON with the durable-event codec and error strings with the shared field cipher. `getEvents()` and `getEventById()` decode both fields. Existing plaintext object/string rows remain read-compatible. New tests verify ciphertext at rest, list/detail round-trip, legacy reads and fail-closed decryption. Exact-head CI for this code commit is pending.
- Current `EventOrchestrator` completion result is a compact action/agent/success summary. The error path receives an exception message; encrypting the durable field protects future/provider/database error text as well.

### Confirmed remaining source review
- Historical plaintext `AIEvent.payload/result/error` rows have not been counted or backfilled. Do not run a historical query/backfill or mutate production without a separately approved staging target, tested backup/restore, exception ledger, key availability and rollback plan.
- Continue inventory of MemoryEngine/AI learning values, few-shot examples, realtime streams, notifications, audit/error logs, exports, Android/browser caches and backup/restore. Confirm ownership, tenant scope, retention, deletion and whether derived PHI is persisted outside the protected codecs.
- Explicit key ID/versioning, rotation, old-key decryption, restore testing and a PHI-free exception ledger remain absent or unverified.
- Historical plaintext `AIMessage`, `AISession`, `Patient.medicalHistory`, `PatientConversation`, `AiApproval` and legacy AI Event rows require a read-only inventory and separately approved staging backfill/retention plan.

### Verification boundary
- Parent HEAD `3a7e299d3eb126010f01ae75980a7b529b51bae6`: CI [41969627116](https://github.com/drtamirlan911-cell/DentVision1/actions/runs/41969627116) passed all four jobs; 2,484/2,484 tests across 279 files. E2E gates Core 249/5 skipped, Browser UX 4, Mobile Design 16, Role/Context 140/28 skipped, Visual Agent 48, Business Owner 11, Organization Owner 8, Playwright CLI and Visual Release passed. Quality Gate [41969627078](https://github.com/drtamirlan911-cell/DentVision1/actions/runs/41969627078), RB-034 [41969627059](https://github.com/drtamirlan911-cell/DentVision1/actions/runs/41969627059) and Vercel Preview passed.
- Parent CI verifies the RB-035 personal-row tenant fix, not the new EventStore result/error code commit `3aa6d0f7af24fbbbb5ed49bc7fac0c75fa2f8bfe`. A fresh exact-head CI is required.
- No staging/production query, migration, PHI backfill, backup restore, key rotation or live provider operation was performed.

## Candidate follow-up — 2026-10-31

- Patient `PATCH /api/patients/:id` now uses `updatedAt` compare-and-set in a Prisma transaction and returns 409 for a stale snapshot. Tooth mirroring and branch assignment are included in that transaction; the branch is validated before any patient write.
- `POST /api/patients` already used row-version predicates for existing rows. The Patient Portal profile writer uses `updatedAt` in its update predicate. `teethStore.ts` has its own row-version guard and transactional tooth/history write. Their full behavior remains subject to exact-head tests.
- Patient deposits now use database-side `prepaidBalance.increment`, avoiding concurrent read/overwrite arithmetic.
- AI transcript content is encrypted at application level for new writes: `AIMessage.content`, `AIMessage.prevUserText` and the `AISession.messages` mirror use the shared `ENC:` field cipher; `/threads/active` decrypts for the authenticated owner. See the current follow-up reconciliation below. Legacy plaintext rows, explicit learned-memory content policy, retention/deletion and staging backfill remain open.
- Source commit `b77552f8078382beabc376ad2af37ba2cb60abff`; test-contract correction `8e7989b5d01eb973220df70b331e5912342f281e`. Exact-head CI must pass before treating the changes as verified. No staging/production database read/write or PHI backfill was performed.


- **Audit base:** `main` at `6581695e91eb70c638bc0b94efb10773d8882dd9` (2026-10-25). The original inventory observations below describe that revision; newer code must be assessed from its current source.
- **Release blocker:** RB-029, P0, PHI / clinical data protection.
- **Status:** the versioned JSON envelope codec, compatibility decoding, guarded backfill utility, canonical Patient CRUD, Patient Portal and odontogram writers are implemented on the candidate. Row-version concurrency protection is now present in the Patient create/upsert, PATCH, Portal profile and odontogram paths. Full downstream-consumer review, AI transcript PHI handling, staging dry run, backup/rollback and exact-head release evidence remain open.
- **Safety boundary:** this document describes source paths and a safe rollout. It does not change schema, encrypt production data, run a backfill or infer anything about the deployed database provider.

## Implementation reconciliation — 2026-10-26

- Current main (`ac913cc3389a294d0b135a852b035ddddb1018ca`) includes the versioned `__dentvisionEncryptedV1` envelope codec in `dentvision-backend/src/lib/phi.ts`; canonical Patient CRUD and odontogram write paths use `encryptMedicalHistory`, and relevant readers decode the envelope before returning clinical data.
- Follow-up review found the Patient Portal profile writer still used `encryptField(String(body.medicalHistory))`, which destroys structured JSON shape; the candidate switches to the shared codec. Additional review found that canonical Patient create/upsert and PATCH boundaries need to reject caller-provided root ciphertext/envelope markers because the codec deliberately supports idempotent internal envelope round-trips. Code commit `2368ff723efd5ea02349fd39dfec47c6ff87360e` on the candidate branch guards all three API writers with `isClientSuppliedEncryptedMedicalHistory`; this prevents replay of untrusted ciphertext from being treated as service-produced data. Route/codec regression tests are added, but exact-head CI is still pending.
- The candidate adds a focused source-contract regression test. The shared codec now also fails closed when a root-level `__dentvisionEncryptedV1` marker is present but its value is malformed or not `ENC:` ciphertext, instead of treating that object as legacy plaintext JSON. Exact-head CI is still pending. No production/staging database operation or backfill has been executed.

- Patient-created AI events no longer copy complaint text or patient names into the durable `ai_events.payload` / AI Employee `actionPayload`. The payload carries only `patientId` and a `hasComplaints` boolean; action handlers re-read and decrypt medical history under `{ id: patientId, clinicId }`. Persisted notification messages are generic. This narrows one derivative-PHI path; other event types that carry clinical fields and AI transcripts remain open.

## Executive finding

`Patient.medicalHistory` is `Json?` in `dentvision-backend/prisma/schema.prisma` (Patient model around line 427) and is created as PostgreSQL `JSONB` in `dentvision-backend/prisma/migrations/init_full_schema/migration.sql` (around line 175). The normal CRM stores a structured object. At the initial audit baseline, the normal CRM wrote structured `medicalHistory` JSON directly into the PostgreSQL JSONB field; the legacy `encryptPatientFields()` wrapper handled only strings, so those writes were not encrypted by that path. The candidate now routes new Patient CRUD and odontogram writes through the versioned `encryptMedicalHistory()` codec, with decoding via `decryptMedicalHistory()` or `decryptPatientFields()`. This source change does not establish the stored state of existing rows: legacy objects may remain plaintext until an explicitly approved backfill is verified.

The audit baseline also had a Patient Portal representation mismatch: `PUT /api/patient-portal/me/profile` assigned `encryptField(String(body.medicalHistory))` into the JSON column. An object became `"[object Object]"` before encryption. Candidate `security/rb029-patient-portal-history-envelope-20261026` now passes the submitted value through `encryptMedicalHistory()` so structured JSON is preserved, and rejects already-encrypted `ENC:` strings / reserved envelope objects from clients. This is a candidate fix, not yet merged or release-verified.

A field-level encryption change must therefore be an application-wide data-contract change, not an isolated utility edit.

## Method and coverage

The audit used source inspection on the exact `main` SHA shown above:

- `medicalHistory` appears explicitly in **58 text matches across 23 files** under frontend, backend, Prisma migrations/schema, tests and docs.
- A wider sweep found **85 textual `prisma.patient` ORM-call lines across 33 backend paths**, including test files. The wider count is not a count of unique API endpoints: some lines contain multiple operations, and many use a restricted `select` only for identity or authorization. These paths must be rechecked for implicit whole-row serialization in implementation review.
- No explicit Prisma JSON-path filter against `medicalHistory` was found in the searched source set. The CRM does read/modify/write the `teeth` sub-object, so JSON object behavior is still a hard compatibility requirement.
- No production database query, dump, backup or migration was run as part of this source-only inventory; actual row-type counts and legacy formats are unknown until an isolated, read-only dry run is approved.

## Read/write and downstream data-flow inventory

| Surface | Current behavior | Encryption/migration implication |
|---|---|---|
| `dentvision-backend/src/modules/patients/patients.routes.ts` — `POST /api/patients` | Builds structured `history` from `body.medicalHistory` plus top-level category/source/allergies/tags/teeth and writes `encryptMedicalHistory(history)`; rejects caller-supplied root ciphertext/envelopes. | New writes use the codec. Existing-row merge semantics and concurrent read/modify/write still require review; existing plaintext rows may remain until approved backfill. |
| Same file — `PATCH /api/patients/:id` | Reads/decodes and merges structured `medicalHistory`, rejects client-supplied root ciphertext/envelopes, then uses `updatedAt` compare-and-set inside a transaction. A stale update returns HTTP 409; the transaction also commits Tooth-row mirroring and validated branch reassignment. | Candidate source fix and concurrent PATCH E2E are present. Exact-head CI must pass; no staging write/backfill is implied. |
| Same file — `GET /api/patients`, `GET /api/patients/:id`, `GET /api/patients/:id/summary` | List, detail and summary paths load Patient rows and pass them through `serializePatient()`. The serializer flattens `category`, `source`, `allergies`, `tags`, `teeth` and returns `medicalHistory`. | These are the main authorized clinical API response boundaries. They must return a normalized object, never a ciphertext envelope. Existing clinic/branch scoping must remain intact. |
| `dentvision-backend/src/modules/patients/teethStore.ts` | `applyToothFindings()` and the related sync path load `medicalHistory`, mutate `medicalHistory.teeth`, and write the whole merged JSON value back. | All tooth updates must round-trip the same codec and preserve non-tooth history. Use a transaction/optimistic-concurrency condition to avoid overwriting newer history. |
| `dentvision-backend/src/modules/patient-portal/patientPortal.routes.ts` — `GET /api/patient-portal/me` | Selects Patient `medicalHistory` and invokes `decryptPatientFields(patient)`, which delegates history decoding to `decryptMedicalHistory()`; the route remains behind portal consent middleware. | The helper must fail closed for valid or malformed envelopes when the matching key is unavailable. Keep identity-linking/self-binding and consent gates before decryption. |
| Same file — `PUT /api/patient-portal/me/profile` | At the audit baseline, wrote `encryptField(String(body.medicalHistory))` directly to the Prisma JSON field. | Historical shape bug described above. Candidate now uses the centralized `encryptMedicalHistory` codec and rejects caller-supplied ciphertext/envelope markers; exact-head CI and downstream review remain pending. |
| `dentvision-backend/src/modules/cross-clinic/cross-clinic.service.ts` | `getHistory()` reads source `medicalHistory` only for an approved, unrevoked, non-expired grant, passes it through `decryptPatientFields({ medicalHistory })`, returns normalized history and writes a `CrossClinicAccessLog`. | The source read now decodes the versioned envelope. Preserve grant validation, source-clinic attribution, expiry/revocation and access logging; verify these gates in exact-head tests. |
| `dentvision-backend/src/modules/ai/os/tools.ts` — `getPatientCard` | Queries the clinic-scoped Patient row and calls `decryptMedicalHistory()` before building the tool result. | This is an authorized PHI read. Preserve IAM/clinic scope and ensure only decoded history reaches the AI tool; PII scrubbing does not protect at-rest or transcript copies. |
| `dentvision-backend/src/modules/ai/lib/piiScrubber.ts` | Recursively scrubs selected identifier keys (name, phone, email, DOB, IIN, address). It does **not** remove the medical-history narrative itself or clinical keys such as allergies/complaints. | Treat model access to clinical history as deliberate, role-scoped PHI access. Separately govern transcript retention and provider transmission; do not claim this scrubber protects the history at rest. |
| `dentvision-backend/src/events/aiEventBridge.ts` → `EventBus` / `EventStore` → `ai_events.payload` JSONB | The PatientCreated bridge now persists only `patientId` and `hasComplaints`; complaint narrative and patient names are not copied into the durable event payload. The rule consumer re-reads the patient under `{ id, clinicId }` and decrypts history in memory. | This closes only the PatientCreated duplication path. Audit other clinical event types and `AIMessage` / `AISession.messages` retention, deletion and access policy separately. |
| `dentvision-backend/src/modules/ai/core/ai.service.ts`, `ai.routes.ts`, `AIMessage` / `AISession` | User prompts and assistant replies are persisted as `AIMessage.content` text and copied into `AISession.messages` JSON. A reply can repeat a clinical-history fact obtained by an authorized tool. | This is an adjacent PHI persistence surface, not the original Patient column. Determine retention, deletion and access rules for AI transcripts; do not assume the Patient codec encrypts it. Tool result objects themselves were not confirmed as a separately persisted field in this inventory. |
| `src/utils/api.ts`, `src/queries/useDataQuery.ts`, `src/store/patient.store.ts`, `src/types.ts`, `src/pages/diagnostics/ReferralForm.tsx` | The UI reads `Patient.medicalHistory`, derives MedicalCard fields, resolves allergies/tooth data and prefills diagnostic referrals. `MedicalCard` includes blood type, chronic diseases, past surgeries, family history, allergies, emergency contact/phone, insurer/insurance number and notes. | Keep the front-end contract normalized as a structured object. Make sure encrypted storage envelopes never leak into React Query/Zustand/UI state. |
| Browser storage and telemetry: `src/lib/localStoragePrivacy.ts`, `src/utils/uiPrefs.ts`, frontend/backend Sentry sanitizers and tests | Patient-scoped drafts are refused/removed by autosave; sensitive field names are detected before localStorage writes. Sentry strips `medicalHistory` in event data/extras and removes fetch/XHR request/response-body breadcrumbs. Tests exist for these controls. | These are useful controls but are not database encryption. Keep and test them; separately test other caches, exports and logs during the implementation rollout. |

### Explicit reference and broad-query surfaces

The 23 files with explicit textual field references are:

- Backend persistence/clinical: `dentvision-backend/prisma/schema.prisma`, `dentvision-backend/prisma/migrations/init_full_schema/migration.sql`, `dentvision-backend/src/lib/phi.ts`, `dentvision-backend/src/lib/phi.test.ts`, `dentvision-backend/src/modules/patients/patients.routes.ts`, `dentvision-backend/src/modules/patients/teethStore.ts`, `dentvision-backend/src/modules/patients/teethStore.test.ts`, `dentvision-backend/src/modules/patient-portal/patientPortal.routes.ts`, `dentvision-backend/src/modules/cross-clinic/cross-clinic.service.ts`, `dentvision-backend/src/modules/cross-clinic/cross-clinic.service.test.ts`, `dentvision-backend/src/modules/ai/os/tools.ts`, `dentvision-backend/src/events/aiEventBridge.ts`, and `dentvision-backend/src/lib/sentry.test.ts`.
- Frontend/API: `src/types.ts`, `src/utils/api.ts`, `src/queries/useDataQuery.ts`, `src/store/patient.store.ts`, `src/pages/diagnostics/ReferralForm.tsx`, `src/lib/localStoragePrivacy.test.ts`, `src/lib/sentry.test.ts`, `src/utils/uiPrefs.test.ts`.
- Existing evidence/docs: `e2e/tests/clinical-core.spec.ts`, `docs/ANDROID_UX_ARCHITECTURE.md`, `docs/RELEASE_BLOCKERS.md`.

The broader 33-path ORM sweep also includes patient lookups in AI agents/context construction, appointments, CRM/treatment cases, diagnostics/laboratories, medical routes, files, compliance/audit, analytics and patient linking. Most are used for identity, access checks or related-domain joins rather than explicit history manipulation; during the implementation change, verify each query that omits `select` and every serializer/LLM/report/export path to ensure the envelope cannot leak or break behavior.

## Current cryptography and tests

- `dentvision-backend/src/lib/fieldEncryption.ts` currently uses AES-256-GCM, a random 16-byte IV and 16-byte authentication tag. The raw format is `iv:tag:ciphertext`; the key is derived from `ENCRYPTION_KEY` using `scryptSync` with a fixed salt. Production throws when the key is absent/too short.
- `dentvision-backend/src/lib/phi.ts` prefixes encrypted strings with `ENC:` and allows unmarked strings through for backwards compatibility. Its `encryptPatientFields()` retains its legacy string-field behavior, while current JSON history writes/read use the dedicated `encryptMedicalHistory()` / `decryptMedicalHistory()` codec. `decryptPatientFields()` delegates its `medicalHistory` property to that codec. The no-key path must fail closed for any reserved envelope marker. No `encryptPatientFields()` production call site was found in the sweep.
- The existing `phi.test.ts` production-failure test supplies a **string** history. It does not prove JSON-object encryption. `teethStore.test.ts`, `cross-clinic.service.test.ts` and `clinical-core.spec.ts` currently exercise object-shaped history, not encrypted envelopes.
- The current format has no field-level ciphertext version or key ID; the helper has no explicit keyring/rotation migration contract.

## Original implementation contract — remaining acceptance checklist

The checklist below predates the shared V1 codec and compatible writers/readers. Treat it as a release-closure checklist, not as a statement that the implementation is absent. The shared codec and current Patient CRUD/Portal/odontogram concurrency guards exist; a single typed repository boundary, all-consumer verification, explicit key metadata/rotation, other-writer concurrency coverage, derivative-PHI controls, staged dry run and rollback evidence remain open unless separately verified.

1. **One codec and one repository boundary.** Introduce a typed `MedicalHistory` codec/repository used by all Patient create/update/read paths. Its public read result is a validated structured object (or `null`); its write method accepts only the validated object. Do not allow route/UI modules to encode/decode ciphertext themselves or spread arbitrary Prisma JSON into the UI.
2. **Versioned encrypted representation.** Persist a tagged envelope with an explicit format version, algorithm and key ID, e.g. `{$format: 'dentvision.phi.medicalHistory', v: 1, alg: 'A256GCM', kid: 'phi-2026-01', ciphertext: '...'}`. Ciphertext must be authenticated with a unique IV per write. Store the envelope in the JSONB field only after all readers/writers use the codec; do not pass the envelope to Prisma-facing reports, the AI model, or frontend state. A separate ciphertext column is an alternative only if the migration plan includes a strict deadline to clear the old plaintext column—keeping both populated would not close the at-rest blocker.
3. **No silent fallback.** Production writes must fail closed if encryption is unavailable. Decryption of a recognized envelope with a missing/unknown key, bad authentication tag, invalid JSON, or unsupported version must fail closed and emit a redacted operational error. Do not interpret ciphertext as an empty history or silently revert to plaintext. Legacy plaintext-object support is temporary and read-only during migration; it must be measurable and removable.
4. **Atomic read/modify/write.** `PATCH`, `teethStore.syncTeeth()` and `applyToothFindings()` must decrypt, validate, merge and re-encrypt without dropping unrelated fields. Use a transaction/optimistic-concurrency predicate based on the row version/`updatedAt`; retry or return a conflict rather than overwriting a concurrent edit.
5. **Keep tenant/branch and consent gates before decryption.** Centralize crypto after authorization has resolved the allowed clinic/organization. Cross-clinic reads still require a live approved grant and preserve the audit log. Patient Portal reads remain self-bound and consent-gated. Decryption itself is not an authorization decision.
6. **Account for derivative PHI.** Decide and test a retention/access policy for complaint text in `ai_events.payload` and clinical details echoed in `ai_messages.content` / `ai_sessions.messages`. A source-column encryption pass cannot remove or encrypt these derived copies. Review backups/exports and relevant data-retention behavior before declaring overall clinical-data protection complete.

## Migration / backfill runbook — do not execute until all path changes and approvals are complete

1. **Read-only dry run in an isolated database.** Count `NULL`, JSON object, JSON array, JSON string, number/boolean and malformed legacy values using `jsonb_typeof`; identify `ENC:`-marked string values separately. Do not print record payloads or clinical values. Record only counts, a time-bound snapshot ID, and non-reversible row identifiers/hashes for exceptions. Verify a tested backup/restore and key availability before any production-sized run.
2. **Deploy compatibility readers and encrypted writers first.** New writes are encrypted/versioned; reads understand both the old object and the versioned envelope. Do not continue dual-writing plaintext. Patient Portal's object/string contract must be fixed here, along with CRM list/detail, odontology, AI, cross-clinic and events.
3. **Batch backfill by stable keyset cursor.** For each eligible row, parse the legacy object, validate its root shape, encode/encrypt it, then conditionally update only if the source value/version still matches what was read. Keep each batch bounded and transactional; use checkpoints so a restart resumes, and make repeated runs idempotent. Concurrent app updates must win over stale backfill work.
4. **Exception handling without PHI.** Unknown legacy types, malformed JSON strings, bad `ENC:` values and crypto errors go to an exception ledger containing patient ID or keyed hash, reason code and timestamps—never the plaintext payload. Do not silently skip them and call the migration successful; quantify them and stop/rollback as specified in the runbook.
5. **Reconcile and verify.** Compare pre/post row counts, NULL counts and representation counts; verify no eligible plaintext object/string rows remain; round-trip a stratified sample in a protected test harness and compare a one-way checksum of canonical JSON (never log the canonical history); run patient/portal/odontogram/cross-clinic/AI integration suites with tenant/branch assertions. Scan candidate API responses to ensure no envelope is exposed.
6. **Close legacy mode and review backups.** Only remove legacy read support after the exception count is zero or formally dispositioned, exact production evidence is reviewed, and rollback/restore has been rehearsed. The migration does not scrub older backups; follow the configured backup-retention lifecycle and access controls, and document the date when plaintext backups have expired.

## Required test matrix before RB-029 can close

- Codec tests: structured nested JSON, Unicode, null, deterministic schema validation, no known plaintext marker in the persisted envelope, randomized ciphertext per write, version/key ID, key rotation, missing/unknown key, invalid tag, unsupported version, malformed JSON and production fail-closed behavior.
- Round-trip API tests: POST/list/detail/summary/PATCH, MedicalCard upsert, Patient Portal GET/PUT with an object payload, `syncTeeth`, `applyToothFindings`, and same-tenant parallel updates preserve all unrelated history fields.
- Downstream tests: authorized AI `getPatientCard` receives decoded data and no envelope; cross-clinic `getHistory` works only with an active grant and records access; AI event payload/AI transcript PHI policy is enforced; reports and generic exports do not expose ciphertext envelopes or old plaintext values unexpectedly.
- Security tests: clinic/branch/organization IDOR denial before decryption, patient-self binding/consent, unauthorized roles, tenant isolation, Sentry/localStorage redaction still passes, and decrypt errors do not return partial records.
- Backfill tests: dry-run causes zero writes; batch resume after interruption; idempotent second pass; concurrent update conflict; malformed value accounting; exact before/after counts; no PHI in console or exception ledger; rollback/restore drill.

## Remaining boundaries

This inventory does **not** establish that every separate Patient field is encrypted. `phone`, `email`, `address`, `notes`, IIN blind index/search behavior, images/documents/storage URLs, visit and treatment-plan fields, AI messages/events and backup copies have their own privacy/data-retention properties. They require their own explicit decisions. RB-029 remains **OPEN / P0** until the codec, all compatible consumers, audited backfill, key operations and exact production evidence are complete.


## AI thread lifecycle candidate — 2026-11-13 (PR #346)

The candidate implementation adds user-controlled persisted-thread deletion and makes “Новый диалог” create a distinct server-side session.

- `DELETE /api/ai/threads/:threadId` derives both the user and active workspace scope from the authenticated token. It never accepts an owner or tenant identifier from the request body. Missing, foreign-user and foreign-workspace IDs return the same not-found response.
- Deletion and creation of the replacement empty `AISession` occur in one database transaction. Existing `AIMessage` rows are removed through the established session foreign-key cascade; no clinical Patient, Visit, EventStore or audit records are erased by this endpoint.
- Session snapshot synchronization updates the scoped parent row first and no longer uses `upsert`. This serializes concurrent synchronization against deletion and prevents a late sync from recreating a deleted session. Child transcript re-encryption proceeds only while the scoped session still exists.
- A stale or foreign `sessionId` on a new query no longer redirects the user to the latest different transcript; the server creates a fresh session in the authenticated active workspace.
- The web UI creates a new persisted conversation separately from deleting one. The delete control uses an explicit confirmation and opens a fresh empty conversation after the server confirms deletion. Session identifiers are refreshed in the workspace/clinic client storage keys.

These are **candidate source changes** until exact-head CI, Quality Gate and merge are complete. They do not close the remaining historical PHI inventory/backfill, other derived-PHI surfaces, retention/export/backup policy, key versioning/rotation, backup/restore or approved staging evidence. No database migration, staging/production query or write, PHI backfill, or production deployment is performed by this change.

## AI transcript and thread-history reconciliation — 2026-10-31

A re-check of the current PR source corrects the earlier statement that AI transcripts were stored as plaintext:

- `AIService.saveMessage()` writes `AIMessage.content` through `encryptAiTranscriptText()`; the helper uses the shared fail-closed `phi.ts` field cipher and rejects malformed `ENC:` markers.
- `syncSessionMessages()` encrypts both `AIMessage.content` and `prevUserText` before mirroring the transcript to `AISession.messages`. `GET /api/ai/threads/active` decrypts both the JSON mirror and the normalized AIMessage fallback.
- Learning/few-shot reads decrypt before model use; feedback updates re-encrypt text. Existing tests cover ciphertext round-trip, legacy plaintext compatibility, malformed markers, production missing-key behavior and feedback/few-shot handling.
- **New findings addressed in this follow-up:** `GET /api/ai/threads` is now filtered by the active `aiSessionScope(req)`; legacy `GET /api/ai/history` now requires explicit authentication, filters by active workspace, decrypts message content while preserving the response shape, and bounds pagination.
- Added regression coverage for encrypted/legacy transcript reads, malformed ciphertext fail-closed behavior, pagination boundaries and source-level route auth/workspace scope.
- AIMemory.value is a separate JSON store. The follow-up below now encrypts all new short/session/long MemoryEngine writes inside a versioned JSON envelope using the shared phi.ts cipher; all MemoryEngine reads decode the envelope. Legacy plaintext JSON remains readable until an approved backfill. Explicit free-form learned preferences remain clinic-scoped; only generic style preferences are mirrored to the user-global scope. Legacy memory backfill and retention/deletion proof remain open.
- **RB-029 remains OPEN / P0.** These source changes do not complete legacy-row backfill, backup/restore proof, key-rotation proof, full PHI-consumer review, retention/deletion acceptance or approved staging dry-run. No database backfill was executed.


## AI memory encryption and scope follow-up — 2026-10-31

- All new AIMemory.value writes through MemoryEngine (short, session, long) now serialize JSON and store it inside a versioned __dentvisionEncryptedMemoryV1 envelope containing ENC: ciphertext from the shared phi.ts cipher.
- All MemoryEngine read methods, including getAllByScope, decode the envelope. Historical plaintext JSON remains read-compatible for staged migration; malformed/unknown envelopes and production writes without the encryption key fail closed. Local development without a configured key retains the existing phi.ts development passthrough.
- Added unit tests for all three write scopes, no known plaintext PHI-like string in stored JSON, encrypted round-trip, legacy reads, listing decode, malformed envelopes and missing production key.
- Explicit free-form learned preferences are no longer copied into the user-global memory scope. Only generic style preferences are mirrored globally; explicit facts remain within the active clinic key.
- STILL OPEN: existing AIMemory JSON rows have not been dry-run or backfilled; retention/deletion, key rotation, direct database consumers and a full preference lifecycle audit still require evidence. No database migration or backfill was executed.


## AI Admin external contact identifier — candidate implementation (2026-11-14)

- WhatsApp/Instagram external identifiers are stored as AES-GCM ciphertext with a clinic/channel-scoped HMAC-SHA256 blind index.
- **Compatibility-first rollout:** ciphertext and blind index are written alongside the legacy externalUserId by default. This lets pre-upgrade webhook workers locate the same row and prevents split conversations during rolling deployment. Plaintext remains intentionally present in this phase; RB-029 is not closed.
- Ciphertext-only strict mode requires AI_ADMIN_EXTERNAL_ID_STRICT_WRITE=true and AI_ADMIN_EXTERNAL_ID_LEGACY_WORKERS_DRAINED=I_HAVE_DRAINED_ALL_LEGACY_WORKERS. The acknowledgement is required before any worker may create a hash-only session or before the backfill can write.
- Backfill defaults to dry-run. Apply additionally requires strict mode, worker-drain acknowledgement, command/environment target confirmation, target-specific DATABASE_URL binding and production backup/approval confirmation. It clears legacy plaintext only after the staged cutover.
- Rotating ENCRYPTION_KEY changes the blind index and requires a coordinated reindex; key versioning and old-key support remain open.
- The Prisma migration is additive and preserves the legacy unique constraint during rollout. Do not remove the legacy column/index until reconciliation proves zero plaintext rows and approved rollback/restore evidence exists.
- Evidence boundary: candidate source only. No staging/production migration, database query, backfill, worker drain, key rotation or backup/restore was performed. RB-029 remains OPEN / P0.
