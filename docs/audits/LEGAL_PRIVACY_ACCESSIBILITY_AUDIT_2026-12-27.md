# Privacy, consent, cookie, consumer-transparency and accessibility audit — 2026-12-27

**Repository:** `drtamirlan911-cell/DentVision1`  
**Branch:** `audit/commercial-readiness-20261219`  
**Baseline reviewed:** `86b8a9f96ec5b89f3bff239a289fb77348a9efb5`  
**Decision:** **NOT READY for commercial release or broad public patient onboarding.**

This is a source/configuration review, not a legal opinion, penetration test, production network capture or confirmation of every deployed runtime integration. No production tables, patient records, payments, credentials or role assignments were inspected or changed.

## Executive decision

| Checklist topic | Current result | Severity |
|---|---|---|
| Privacy, agreement, return terms | Public pages and repository drafts differ; operator details/approval absent; account-erasure promise was inaccurate | P0 |
| Kazakhstan data residency | Neon project metadata reports `aws-us-east-2`; active production `DATABASE_URL` mapping still needs confirmation | P0 |
| Mandatory consent | Registration checkbox was not linked to documents or written to ledger; Google registration bypassed it | Fixed in candidate for Terms/Privacy only |
| Patient consent failure | Portal UI opened protected children if consent-status API failed | Fixed in candidate; fail closed |
| Medical/guardian consent | Patient data-processing agreement is unpublished; no guardian/parent verification flow found | P0 |
| Cookie inventory / banner | Cookie policy listed SDK cookies without matching web initializers and described a non-existent preference panel | Partially fixed; real consent manager/network capture remains open |
| Third-party SDKs | Google Fonts, conditional Google Identity and conditional Sentry detected; no GA/Meta Pixel/Intercom initializer found in checked frontend source | P1 verification |
| Unsubscribe | In-app notification preferences are not marketing unsubscribe; outbound email provider returns null; SMS/WhatsApp can be clinic-configured | P1 |
| Data minimisation | Patient signup asks name/email and optional phone; no IIN/DOB. Existing medical intake categories still need purpose mapping | P1 |
| Minors | No patient age/guardian consent and evidence workflow found | P0 |
| Fake reviews | Missing rating displayed five stars | Fixed in candidate |
| Alt text | Before/after clinical case images lacked alt | Fixed in candidate |
| Stock-photo / patient-image rights | No obvious static stock library found in scanned assets; no complete proof of user-image licences or patient publication consent | P1 |
| Delete-my-data | No erasure endpoint found; candidate adds auditable support-request intake, not automatic erasure | Partially fixed |
| Hidden payments / refunds | Reviewed clinic billing uses explicit plan selection and QR; legal terms promise recurring renewal/refund behavior not yet reconciled with all actual providers | P1 |
| Keyboard / contrast | Some shared keyboard and geometry checks exist; complete axe/WCAG 2.2 AA evidence absent | Partial |

## Confirmed source findings

### 1. Legal texts are preliminary

Legal source files are marked DRAFT or planned and contain placeholders for the operator's registered name, BIN/address, legal contact, approval date and Kazakh translation. The public Privacy page is hard-coded separately from the Markdown policy and made stronger claims than the reviewed evidence supported (for example, the exact IIN HMAC treatment and blanket encryption claims). The public Terms previously said an account could be deleted in Profile Settings, but no matching erasure action or endpoint was found.

The candidate changes the public shell to visibly state that the current text is preliminary and not approved, and removes the inaccurate immediate-delete promise. Public Privacy also names OpenAI as a processor when AI text/image generation features are used; precise contract, data region, retention and controller disclosures remain open. This warning is not legal approval and does not close the legal blocker.

### 2. Consent collection and patient access

The shared authentication middleware now derives the user's consent audience from the verified role/workspace and fails closed for protected API requests: missing or stale mandatory documents return `403 CONSENT_REQUIRED`, while consent-status database failures return `503`. Only explicit, method-scoped consent, identity recovery, patient-linking, support-request and owner-scoped legal-document routes are exempt. The patient portal client also fails closed when the consent-status request errors or returns incomplete data. `SUPERADMIN` and `PLATFORM_OWNER` remain outside customer click-wrap.

Registration links to the public Terms and Privacy pages and requires an explicit checkbox for password and Google signup. The checkbox no longer silently creates acceptance records for preliminary texts: the client writes a Terms/Privacy record only when the catalogue says the exact document is published and hash-verified. Public registration now accepts only the unprivileged `PATIENT` intent or the default `STUDENT`; clinic/partner roles still come from verified organization scope or invitation. The server derives the applicable audience from the authenticated role/workspace; a query parameter cannot select another party's consent set.

The patient data-processing consent is explicitly marked DRAFT. No acceptance — including a legacy `Consent.accepted=true` row — authorizes access while the current text is unpublished. Once a document is approved, a current acceptance is recognized only when the latest append-only event matches the exact version, SHA-256, locale and purpose. Legacy rows without that evidence become stale and require the subject to accept the exact published edition again. New or unconsented patients cannot pass the patient gate until the approved consent is published and accepted.

Each consent acceptance/revocation now updates the current `Consent` row and creates a `ConsentEvent` evidence record in the same database transaction. Evidence includes type, version, accepted/revoked state, document hash, locale, publication status, purpose, link, audience, role, organization/session context, IP and timestamp. The authenticated history endpoint and Settings > Security view expose the user's own events without returning IP addresses. The existing AuditLog remains as a parallel security audit. The event model has no application update/delete route. The migration also adds a database trigger that rejects UPDATE/DELETE; the only permitted update is `userId=NULL` when the parent account is deleted. An accepted-event CHECK constraint rejects records without a published SHA-256, locale, purpose and link. Statutory retention periods and deletion-request reconciliation still require legal approval. Draft hashes remain null; publication must use the SHA-256 of the exact approved rendered edition.

AI assistant and image-analysis consents remain separate and unpublished. AI use also requires a patient-linked date of birth confirming age 18 or older. Under-18 patients and records without a valid birth date remain blocked until a verified legal-representative workflow is implemented. Revocation remains possible even if the patient link is later removed.


### 4. Marketing-data minimisation

The original clinic marketing context read completed appointment metadata, extracted ICD-10 diagnosis codes and counts, and included those values in the context sent to the configured OpenAI API. It also used individual appointment-level prices and allowed arbitrary service labels and free-form promotion descriptions to reach the model. Patient names were not explicitly selected by the diagnosis aggregate, but health codes, individualized charges and small cohorts can still reveal sensitive information.

The follow-up candidate removes diagnosis/ICD fields and the ICD parsing routine from the marketing context. It only uses service names that match the clinic's currently active public price-list entries, suppresses service and month aggregates smaller than five records, and suppresses the total analysed appointment count below five. Doctor counts below five are suppressed, free-form promotion descriptions are excluded, and service prices now come from the active public price list rather than individual appointment metadata. Low-count observed services are not falsely labelled as unused. Tests cover diagnosis exclusion, allow-listed service labels, promotion-description omission, public-price sourcing and small-cohort suppression. This is a source-level reduction of the marketing prompt; it does not close the separate patient AI-assistant PHI processing review.

The public Privacy draft now identifies OpenAI API as a processor for text/image generation when AI features are used. Its actual regions, retention, contract and data-use terms still need controller/legal confirmation.

### 5. Cookie inventory and third parties

The checked web source uses cookie names `accessToken`, `refreshToken`, and `dv_csrf`; `sessionStorage` includes `dv_tokens`; `localStorage` includes `dv_remember_me` and `dv_ui_prefs`. Google Fonts are loaded from Google domains. Google Identity Services loads only when `VITE_GOOGLE_CLIENT_ID` is configured. Sentry initializes only with `VITE_SENTRY_DSN`; the inspected configuration disables default PII and cookies.

No initialization of Google Analytics, Meta Pixel or Intercom was found in the checked web dependencies/source. That is a repository-scoped finding, not a guarantee about CDN/edge cookies, reverse proxies, deployment dashboards or later runtime integrations.

The old source cookie policy listed `_ga`, `_gid`, `_gat`, `_fbp`, `__cf_bm` and Intercom IDs and claimed that a preference panel existed. The candidate replaces that false inventory with a source-derived draft. An informational cookie notice and public inventory page are added, but the notice is explicitly not a consent manager; it does not block Google Fonts, Google Identity or Sentry until a user choice. Production/Preview clean-browser network capture remains required.

### 6. Data residency and cross-border processing

Neon project metadata for `DentVision-DB` reports region `aws-us-east-2` (United States). This is not, by itself, proof that the production API's active `DATABASE_URL` points to this exact Neon project. The deployment owner must confirm the active connection and all replicas/backups/object-storage routes. If this project holds Kazakhstan personal data, a US region conflicts with the draft's Kazakhstan-only storage representation and requires a P0 remediation before launch. No production database tables or rows were queried.

### 7. Data rights and erasure

No direct account erasure endpoint or action was found in the reviewed profile/settings/auth routes. The candidate adds a Settings entry that opens an existing audited support ticket, prefilled as a request for erasure/restriction. It warns that the ticket does not erase records automatically. Support triage directs the request to privacy/legal and prohibits automatic deletion of clinical, financial and audit records. No fixed response deadline is encoded for erasure; the applicable period must be confirmed against current legislation and request category. A separate automated-processing objection route is high priority and has the three-working-day handling period required by Article 19-1.

This is a request intake route only. A complete fulfilment process still needs identity verification, controller/legal review, per-data-set legal basis/retention matrix, decision and response notification, execution/backup handling, audit evidence and applicable response deadlines.

### 8. Reviews, media and accessibility

The public Profile previously converted a missing rating to five stars. The candidate shows only a valid integer rating from 1 to 5, otherwise “Оценка не указана”. Before/after case images receive contextual alt text.

A static licensed stock-photo library was not obvious in the public asset paths scanned. This does not establish the rights to user-submitted URLs, generated images or clinician/patient content. Clinical case images require a distinct, specific permission to publish identifiable patient material, plus rights provenance and a removal route.

Shared UI contracts include semantic keyboard tabs and reduced-motion controls. Mobile/role gates check clipping, focus names, overflow and hit targets. A complete automated axe/WCAG 2.2 AA run, colour-contrast measurement across all themes/states, screen-reader review and keyboard-only end-to-end acceptance were not evidenced. Do not describe the platform as WCAG compliant.

### 9. Payments, returns and unsubscribe

The inspected clinic billing screen shows plan selection and QR payment. That does not prove all billing providers or subscription products behave the same way. The draft Terms' recurring/renewal and pro-rata refund promises must be checked against every actual provider contract and the deployed UI before publication. The Marketplace offer contains detailed delivery/return timelines that this audit did not prove operationally.

A return/complaint information page and checkout link are added, but the page explicitly says a single approved platform-wide refund policy is not verified and does not invent deadlines. Before order confirmation, the product must consistently disclose seller/performer, full price, delivery availability/cost and relevant conditions for each seller/order.

In-app notification preference toggles are not an unsubscribe mechanism for marketing. The notification dispatcher has no configured email provider (returns `null`); SMS/WhatsApp may be sent when clinic configuration permits. A campaign-specific basis, per-channel marketing opt-out, suppression list and auditable unsubscribe flow were not found. Do not enable marketing sends until these controls are built and verified.

## Kazakhstan legal checkpoints for counsel

These are law-source checkpoints, not legal advice:

- Personal Data Law No. 94-V, Article 8: the consent record must disclose operator identity, subject, duration, third-party and cross-border transfer, public disclosure and the list of collected data; consent may be given or withdrawn by a legal representative where applicable. The current provision and 2026 amendments require counsel to check effective dates. [Adilet — Article 8](https://adilet.kz/ru/laws/o-personalnykh-dannykh-i-ikh-zashchite-21-05-2013-no-94-v/st-8/)
- Personal Data Law, Articles 10-1, 12 and 16: from 25 August 2026, owners/operators/third parties must notify the authorised body before beginning and after ceasing processing, unless the statutory SME exemption applies; collection must be necessary and sufficient; database/digital storage must be considered against the Kazakhstan territorial requirement; cross-border transfer has statutory conditions. The exemption must be assessed using the current statutory operator category, not guessed from the clinic's commercial size. [Adilet — Law No. 94-V, amendments](https://adilet.zan.kz/eng/docs/Z1300000094) [Adilet — Law No. 94-V](https://adilet.zan.kz/eng/docs/Z1300000094)
- Personal Data Law, Article 19-1: when automated processing affects rights or legitimate interests, explain its procedure and consequences, provide an objection path, and consider the objection and notify the subject within three working days. [Adilet — Article 19-1](https://insecure.zan.kz/rus/docs/Z1300000094)
- Digital Code, Article 41: a subject may request erasure, anonymisation or restriction; where statutory retention is required, access may need to be restricted and processing suspended, subject to the listed exceptions. [Adilet — Article 41](https://adilet.kz/ru/laws/tsifrovoy-kodeks/st-41/)
- Online Platforms and Online Advertising Law, Article 20: targeted ads must be labelled; profiling from health and specified identifying/sensitive data is prohibited; targeted ads must not be distributed to users identified as minors. [Adilet — Article 20](https://adilet.kz/ru/laws/ob-onlayn-platformakh-i-onlayn-reklame-10-07-2023-no-18-viii/st-20/)
- Consumer Protection Law, Article 30: electronic-commerce sellers must disclose delivery availability, cost and other delivery terms before contract conclusion. [Adilet — Consumer Protection Law](https://old.adilet.zan.kz/rus/docs/Z100000274_)

**2026 regulatory update that must be reflected in the release decision:**

- Law No. 326-VIII of 24 June 2026 added Articles 10-1 and 25-1 to the Personal Data Law and the amendments took effect on 25 August 2026. Article 10-1 requires owners, operators and third parties to notify the authorised body before beginning and after ceasing processing, except where the party qualifies as small or medium. This is not a blanket exemption for a clinic based on its revenue or legal form. [Adilet — Law No. 326-VIII](https://old.adilet.zan.kz/rus/docs/Z2600000326) [Official government explanation](https://www.gov.kz/org/maidd/press/news/details/1289733?lang=ru)
- Article 25-1 counts the total unique data subjects processed across one or more digital objects: small up to 10,000; medium from 10,000 to 500,000; large from 500,000 and above. Where restricted-access personal data is processed, the category is raised by one level. Medical records and dental/diagnostic images must therefore be treated as a high-risk restricted-access workload until Kazakhstan counsel confirms the precise data classification. A medium operator processing restricted-access data is elevated to large; the associated Article 10-1 notification duty must be assessed on that elevated category. [Adilet — current Personal Data Law](https://insecure.zan.kz/rus/docs/Z1300000094) [Official government explanation](https://www.gov.kz/org/maidd/press/news/details/1289733?lang=ru)
- Order of the Deputy Prime Minister — Minister of Artificial Intelligence and Digital Development No. 534/НҚ of 3 September 2026, registered 4 September 2026 as No. 39823, amended the Personal Data Protection Rules. The current Rules require MFA for personnel with access to restricted-access personal data at the medium category, role-based access, event logging, incident procedures, training, vulnerability analysis and internal control. Large-category safeguards add independent security audit, monitoring, privileged-user/action control, penetration/vulnerability testing and recovery measures. [Adilet — Order No. 534/НҚ](https://insecure.zan.kz/rus/docs/V2600039823)
- The same Rules expressly require restricted-access personal data to be processed through digital objects located in Kazakhstan (para. 16) and stored in a database/digital object hosted in a server room or data centre located in Kazakhstan (para. 18). The Rules require a responsible person for personal-data processing at a legal entity (para. 19) and notification to the authorised body within one working day after discovering a personal-data security incident (para. 23). An overseas processor, analytics service or model API does not become compliant merely because a user ticks a consent box. [Adilet — Order No. 534/НҚ](https://insecure.zan.kz/rus/docs/V2600039823)
- The Digital Code No. 255-VIII of 9 January 2026 is in force under Article 106 and repeals the 2003 Law on Electronic Document and Electronic Digital Signature. Articles 49 and 62 require a genuine EDS-backed record with verifiable authenticity, ownership and immutability; the Code also requires lawful possession/use of the private key and verification of the signer’s authority for a legal entity. A click-wrap acknowledgement is not an EDS electronic document. [Adilet — Digital Code No. 255-VIII](https://old.adilet.zan.kz/rus/docs/K2600000255)

**DentVision impact:** determine the owner/operator/third-party role for every data flow and count unique subjects across all digital objects. The current Neon project metadata showed Ohio, US; the Render API service metadata showed Oregon, US. These facts establish that the infrastructure is not presently evidenced as Kazakhstan-hosted, but they do not prove that real patient data was stored or transferred there, and the Render-to-Neon connection was not verified. Do not enable real medical-data processing until the locations of the production database, backups, replicas, object storage, logs, support systems, analytics and AI processors are documented and restricted-access data is hosted/processed in Kazakhstan. A lawful cross-border transfer analysis under Article 16 is separate and cannot displace the domestic-storage/processing requirements above.

Kazakhstan counsel must validate the controller/operator/third-party allocation, subject counts and elevated category, any Article 10-1 notice, responsible-person appointment, health-sector/medical-secrecy rules, minor/legal-representative pathways, breach notification process and each processing purpose before launch.

## AI consent implementation status (27 December 2026)

The patient-facing AI documents are deliberately marked **DRAFT / unpublished**. Patient AI status and image-analysis checks require the current document to be published with a valid SHA-256 hash; an old accepted row cannot authorise processing of an unverified edition. The consent endpoint rejects new acceptance while the catalogue is not publishable. This is a safety gate, not a claim that the legal text is approved.

The AI assistant permission is separate from image-analysis permission. A patient must be linked to a patient record to accept; acceptance is idempotent, versioned in the existing consent ledger, and audited. Revocation is supported. Image analysis requires a linked portal account and a current purpose-specific consent; a clinic-level toggle is not treated as a substitute for the patient's consent. The UI exposes the draft text, clearly states that processing remains blocked, and offers no acceptance action until publication.

The external model provider and transfer geography are not yet evidenced as compliant. The present code path calls the OpenAI API endpoint; the project must not describe this as Azure OpenAI, EU hosting, anonymisation, or a signed DPA until contracts, deployment configuration and network traces prove those claims. Do not publish either AI consent until the operator, processor, exact fields, purposes, locations, retention, safeguards, legal basis and withdrawal consequences are confirmed.

## Candidate code changes

- Patient consent checks fail closed on network/API/status inconsistency.
- No Accept action is shown for the unpublished medical-data consent.
- Terms/Privacy registration requires explicit acknowledgement; a legal ledger write is made only for a published, hash-verified version on password and Google signup.
- Consent catalogue public links now match actual public routes; unpublished platform/AI documents are not linked as if published.
- Public legal shell displays draft status; public Privacy claims are softened where not proven.
- Cookie policy is updated to source-derived inventory; an informational notice is added and explicitly not a consent manager.
- Settings provides a privacy/data-deletion request route through support ticketing, not a false instant delete.
- Profile no longer fabricates five-star reviews and before/after images have alt text.
- Returns/data-processing information pages are explicitly marked preliminary; checkout links to returns information.

## Release decision

**NOT READY.** The candidate now has method-scoped server-side click-wrap enforcement, a shared workspace gate, consent evidence events, patient-only public registration intent, strict publication/hash validation for AI consents, and safer organization-document access. It still does not close Kazakhstan data residency, approved and hash-published legal documents, a real NCALayer/eGov EDS adapter with cryptographic certificate/signature verification, medical and guardian consent, purpose/recipient-specific disclosure, consent-event database immutability and retention, deletion fulfilment, network-level cookie inventory/withdrawal, marketing unsubscribe, contractual billing/returns or full accessibility acceptance. The in-platform acknowledgement endpoint is not a Kazakhstan EDS, and the organization verification path must remain blocked until a genuine trusted EDS integration exists. Do not merge or enable broad public patient onboarding until the P0/P1 items are closed.


## Implementation addendum — 27 December 2026 (PR #372)

The following changes are implemented on the PR branch but have not been merged or deployed:

- The legal consent catalogue requires `PUBLISHED` status, a 64-character hexadecimal SHA-256, locale, purpose code and link before a new acceptance can be recorded. The public Terms, Privacy, patient data-processing, platform offer and patient AI texts remain `DRAFT` with null hashes; none has been published by this patch.
- A role-derived API consent gate is wired into the shared authentication middleware. It fails closed on a missing/stale mandatory consent or an inability to read consent state. Its bypass list is constrained by exact HTTP method; identity linking, current-user consent APIs, patient support requests and organization-owner legal-document review remain possible without opening clinical/operational endpoints.
- A shared frontend gate is added for protected workspaces. It does not offer an accept action for an unpublished/unhashed document. Patient portal retains its existing dedicated gate.
- Public signup may request only `PATIENT` or default to `STUDENT`. Owner/doctor/laboratory/diagnostic/supplier/platform roles remain organization-scoped or invitation-derived.
- `ConsentEvent` and a migration preserve a transactional event history of acceptance and revocation in addition to the existing current-state `Consent` row. A user can inspect their own history in Settings > Security. The migration has not been applied to production.
- `POST /api/partner/legal/documents/:id/sign` now records only an in-platform acknowledgement (`202`); it no longer writes `ecpStatus=signed`, publishes the document or creates fake EDS metadata. Organization verification now rejects that acknowledgement and requires EDS evidence from a named Kazakhstan provider. There is still no completed NCALayer/eGov integration or cryptographic certificate-chain validation, so this does not make EDS signing operational.
- `GET /api/partner/legal/documents` is read-only; legal document, profile, invoice, export and history reads require the organization's legal-owner authority.

The exact implementation and tests are tracked in PR #372. CI must pass on the final PR head, and the legal document texts, organization identifiers, EDS integration, staging migration and data-residency review remain release blockers.


### Organization-owner legal onboarding UI

The owner-facing `OrganizationLegalPanel` is mounted in the shared consent gate for organization audiences and in Settings > Organization. It loads the current organization and legal partner profile, collects the organization legal name, BIN/IIN, authorized signatory, registered address and IBAN, creates or updates the legal package, lists document versions/statuses, opens document HTML in a sandboxed iframe and exports HTML copies. It does not invent missing legal details. The EDS status explicitly says the provider is not connected; no click-wrap action is labelled as an EDS signature. Backend legal-owner checks remain authoritative.
