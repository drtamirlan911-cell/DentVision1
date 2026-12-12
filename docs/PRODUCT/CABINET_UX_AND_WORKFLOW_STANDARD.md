# DentVision — Cabinet UX & End-to-End Workflow Standard

**Status:** ACTIVE PRODUCT EXECUTION CONTRACT  
**Created:** 2026-11-20  
**Parent:** `docs/DENTVISION_MASTER_SPEC.md` v5.0  
**Execution sequencing:** `DENTVISION_EXECUTION_PLAN.md`  
**Evidence / gaps:** `docs/SYSTEM_AUDIT.md`  
**Related domain contract:** `docs/DENTVISION_LAB_PLATFORM_EXECUTION.md`  
**Applies to:** every existing and future DentVision cabinet, desktop, mobile and PWA.

This document records a standing product requirement: **every DentVision cabinet must be easy to understand and operate end-to-end, not merely contain the required pages.** It expands the cabinet law in Master Spec 5.0; it does not replace the Master Spec, create duplicate domain models, or certify current implementation.

## 1. Product rule — one ecosystem, many clear workspaces

A user should not have to understand DentVision's internal module structure. The system must understand the user's identity, active organization, branch, role, current work item and intent, then expose the next correct action.

The platform remains one ecosystem with:

- one person identity;
- multiple independent organization memberships and scoped roles;
- one explicit active organization / branch / workspace context;
- canonical records shared across the relevant cabinets;
- separate operational views for owners, operators, clinicians, technicians, candidates, students, buyers and platform staff;
- shared notifications, tasks, audit, files, finance and AI assistance, each scoped by authorization.

**A cabinet is an operating environment, not a collection of CRUD pages.** It must take a user from an incoming need through execution, handoff, result, communication and financial close-out where applicable.

## 2. Universal cabinet experience contract

Every cabinet, without exception, must follow the same underlying interaction model. The visible content and actions vary by role and domain.

### 2.1 Persistent context header

The header always makes clear:

- current organization and organization type;
- current branch when branch-scoped;
- active role/capability;
- current workspace;
- context switch action;
- notifications and help/AI access.

The context must remain visible on mobile. Switching context must refresh data, actions, AI context, notifications and finance scope together. Never silently choose the first membership when more than one valid context exists.

### 2.2 Today / Command Center

The home screen answers these questions in this order:

1. What requires my attention now?
2. What is overdue, at risk or blocked?
3. What is the next action I am allowed to take?
4. What is scheduled next?
5. What changed since I last visited?
6. What is the operational / financial result?

Prioritize **actionable work queues and exceptions**, not decorative KPI walls. KPIs support decisions; they do not replace the workflow.

Examples:
- diagnostic center: referrals to accept, studies to acquire/read, reports awaiting signature, equipment downtime;
- medical laboratory: specimens to receive, samples at risk, work awaiting QC, results awaiting authorized release;
- dental laboratory: new cases, due-soon production, work at QC, remakes, dispatch waiting;
- supplier: orders to accept/pick/pack, low stock, delivery exceptions, returns, settlement discrepancies;
- academy: cohort starts, learners at risk, attendance gaps, grading queue, certificates to issue;
- employer: new applications, unread candidate responses, interviews today, offers expiring.

### 2.3 Primary work queue

A cabinet must have a primary task list or board with:

- useful default sort (urgency, SLA, next action);
- clear status and responsible person;
- due date / time remaining where relevant;
- meaningful filters and saved views;
- search within the authorized organization/domain;
- bulk actions only where safe and permitted;
- direct open into the work-item detail;
- visible empty, loading, error and stale-data states.

Avoid making users click through several dashboard cards to find the queue they use all day.

### 2.4 Work-item detail workspace

Every important business object (study, specimen, lab case, order, product, course, application, offer) has a stable detail view containing:

- identity and current status;
- critical fields and originating party;
- assigned owner / next responsible role;
- due date, SLA and blocking reasons;
- complete ordered event timeline;
- attachments and version history;
- comments / communication appropriate to the role;
- next valid actions;
- linked entities (patient, referral, clinic, lab, product, payment, student, vacancy);
- audit-safe actor and timestamp evidence.

The detail view must be the place where the user finishes the work, not a read-only summary that sends them to unrelated pages for each action.

### 2.5 Actions and workflow language

- Each screen has one visually primary next action; secondary actions are grouped.
- Use domain verbs: “Принять биоматериал”, “Отправить на QC”, “Подписать заключение”, “Подтвердить доставку”, “Выдать сертификат”, not a generic “Изменить”.
- Explain why an action is unavailable and what prerequisite is missing.
- Destructive, financial, clinical, legal, release and externally visible actions require the correct confirmation and authorization.
- Do not ask the user to re-enter information already known in a canonical record.
- Preserve drafts and form state safely when moving between detail, tabs or temporary network failure.
- Use explicit cancellation, rejection, correction and retry paths. Do not silently overwrite an earlier event.
- The UI must never allow a transition that the backend state machine would reject.

### 2.6 Role-first, progressive disclosure

The default navigation is short and role-specific. Advanced operational areas appear only when needed or permitted.

- Owner/director: workload, exceptions, team, economics and controls.
- Operator/coordinator: intake, queue, assignment, communication and handoff.
- Specialist/technician: assigned work and the next production/clinical step.
- Reviewer/approver: QC, validation, sign-off and release.
- Cashier/finance: payment, invoice, settlement, refund and reconciliation.
- Student/candidate/buyer/patient: personal items and their own history, never organization administration.

A user who combines roles sees the union of authorized capabilities inside the same active context; the UI must not create duplicate accounts or force account switching.

### 2.7 Mobile and accessibility

Mobile is a designed workflow, not a compressed desktop table:

- show the active organization and role persistently;
- prioritize today's tasks, urgent exceptions and the next action;
- use full-screen work-item views, bottom sheets and sticky action bars;
- keep scanning, camera capture, file upload, barcode and signature flows practical;
- make tables transform into cards or focused lists;
- never hide a critical status or confirmation below an inaccessible hover;
- use readable touch targets, keyboard support, visible focus, labels and meaningful errors;
- support interrupted work and safe resumption.

The exact desktop and mobile layouts may differ; the domain state and permissions must not.

### 2.8 Shared system behavior

All cabinets use the shared platform capabilities instead of re-implementing them:

- scoped search and organization context;
- tasks, durable notifications and reminders;
- file access and immutable/audited document versions where needed;
- role/branch/organization authorization on every endpoint;
- shared finance ledger, refund and payout primitives where appropriate;
- idempotent event publication and retry;
- audit trail for every protected transition;
- AI that can explain, summarize, navigate and draft within the active scope;
- confirmation gates for clinical, legal and financial mutations.

### 2.9 Sidebar, cabinet return and deep-link contract

- The shell exposes **one** persistent action to return to the active cabinet. Do not render a second button that duplicates the same destination beside the context card.
- The persistent context control in the sidebar identifies the active organization, organization type and scoped role; its primary action returns to that organization's role-appropriate cabinet. The global header contains the single organization/branch selector. Do not duplicate the selector as a second sidebar button. When no context is selected, the cabinet shortcut opens that global selector.
- When no context is active and more than one membership exists, show an explicit “Выберите рабочее пространство” state and open the selector. Never infer a context from a stale global role or silently pick the first membership.
- The organization selector distinguishes organizations by type as well as name and role. Branch selection is visible and remains inside the selected organization.
- The workspace selector must distinguish an actually active context from an unselected membership list. An unselected item is never treated as active merely because it is the only result; selecting it must execute the authenticated context switch before navigation.
- When a user has more than four organization contexts, the selector provides search across organization name, workspace type and scoped role. The active context stays pinned and visible after filtering.
- In an active organization, primary navigation shows the role's operational work. Cross-ecosystem destinations (marketplace, learning, jobs and community) move to a secondary “Ещё в DentVision” area instead of competing with daily tasks.
- On mobile, the “Кабинет” bottom-navigation item always returns to the selected organization's role-specific start section; when no context is selected, it opens the context selector.
- The mobile navigation drawer uses the same role-first route list as the desktop sidebar. Do not repeat those same workspace routes in page-local horizontal tab bars; retain only local filters and controls. The fixed bottom bar is reserved for high-level destinations such as AI, Cabinet, More and a distinct permissioned diagnostics entry; the same AI destination must not also appear in the mobile drawer. Marketplace, learning, jobs and community remain secondary after sign-in.

- Sidebar groups are role-first. A technician, receptionist, finance employee, reviewer and owner must not receive the same long feature catalog. Show only workflows that the role can open; backend authorization remains authoritative for every action and record.
- A sidebar item that opens a tab must encode the tab in the URL. The workspace must respond when that URL changes while the page remains mounted, preserve query parameters relevant to the active context, and restore the selected tab on browser back/forward.
- A deep link to a tab not granted to the active role must fall back to a permitted default. It must never show a blank panel, expose an unavailable action or switch organization.
- Do not present placeholder or unimplemented routes as working business processes. Hide them from operational navigation until the workflow is implemented, or label the limitation explicitly outside the primary task navigation.
- Clinic employees receive a focused sidebar by scoped role: doctors, assistants/front desk, management and finance each see an appropriate work route; IAM page permissions still filter every item.
- Dental-lab QC specialists may perform quality checks without inheriting team administration, service pricing, finance or shipping management.
- Academy navigation exposes only workflows that are implemented in the current cabinet. Placeholder sections must not appear as actionable sidebar destinations.
- URL-backed tabs in the lecturer, academy, medical-lab, dental-lab and diagnostic-centre cabinets must respond to route changes while mounted and restore state from browser history.
- The organization / branch selector remains accessible even when the account has only one organization: that organization may still contain multiple branches. When a context has not yet been selected, the primary cabinet action opens the selector; do not show a duplicate “connect context” action.
- Keep the sidebar visually focused: open the active contextual group; when a workspace is at its root without a matching tab item, open only its first operational group. Other groups remain collapsible, including on mobile. Do not expand every partner section simultaneously.
- Return destinations are employee-task-aware: clinic cashier → cashier, clinic accountant → finance ledger, medical-lab finance → finance, dental-lab QC → quality queue, dental-lab technician → assigned priority tasks, dental-lab logistics → shipping, diagnostic finance → settlements/finance (not the cashier collection queue), diagnostic quality → results, radiology → assigned worklist.
- Diagnostic-centre menus distinguish owner/admin/manager, reception/operator, radiologist/technician, quality and finance. The clinical cashier queue is shown only when the role has both billing-management and diagnostics-read access, because it contains referral/patient context. Finance-only staff without diagnostics-read land in settlements and must not receive a clinical cashier deep link.
- Employer menus distinguish recruiter and viewer: recruiters see candidate/interview work; viewers see hiring status without an unnecessary public market shortcut.
- Supplier owners receive a direct `Команда сотрудников` destination; supplier managers receive sales, inventory, catalog, returns and partner-growth workflows without an owner-only team link. The supplier workspace must reject a direct `?tab=team` request for non-owners and return them to the overview.
- The mobile bottom navigation must expose a **Кабинет** destination for the selected organization, using the same role-specific home route as the desktop context card. Do not show a CRM shortcut for a selected non-clinic partner context.
- With multiple memberships and no selected active workspace, the mobile **Кабинет** action opens the organization selector. It must never select the first membership automatically.
- The cabinet indicator remains active across tabs inside that workspace, while its click returns to the role start tab. Preserve organization identity in query-backed workspace routes while ignoring only the current tab for the cabinet-level active indicator.
- Protected partner routes must resolve against active organization scope; diagnostic routes must also match a route present in that active role's menu. Legacy/global clinic page lists must not strand a valid partner membership, and APIs remain authoritative for data/action authorization.
- The selected workspace role shown in the context card and organization selector must come from that membership's `roleKey` / `role`, not from the user's global account role. Prefer a mapped scoped role label, then the saved membership label; use the global role only when no organization is active.
- During IAM hydration, a clinic cabinet return must not resolve to `/` just because the page list has not loaded yet. Preserve the role-derived clinic home until a non-empty allowed-page list is available.
- Automated coverage must include: return to the same cabinet from another module; switch A → B → A; same-named organizations of different types; branch selection; role-specific menu visibility; query-backed tab activation; unauthorized-tab fallback; and browser history restoration.

### 2.10 Role-start guidance and first-screen density

- Role-start guidance must identify the employee's responsibility and the next useful action without displacing the operational queue. On mobile, use the compact presentation: keep the role/heading/short description visible and collapse explanatory steps by default; retain all steps for users who choose to expand them.
- Do not render an expanded multi-step introduction above the work queue when a compact role-start variant already exists for that cabinet. Keep the first screen focused on live workload, exceptions and the next action.

## 3. Domain-specific operating contracts

## 3.1 Diagnostic Center OS — RIS/PACS, not just referrals

**Primary users:** owner/director, registration/front desk, modality technician, radiologist/diagnostician, cashier/finance, administrator.

### Owner / command center
- new referrals and bookings awaiting confirmation;
- today's schedule by modality, room and staff;
- equipment uptime / downtime and capacity;
- patients waiting, studies not acquired and reports not completed;
- reports awaiting signature/review;
- turnaround-time exceptions;
- services/pricing utilization;
- payments, receivables, settlement and profitability;
- staff workload and branch comparison.

### Main navigation
`Today · Referrals · Schedule · Worklist · Studies · PACS Viewer · Reports · Services & Prices · Equipment/Rooms · Staff · Finance · Analytics · Settings`

### Canonical diagnostic workflow
`Referral received → clinical/identity completeness check → accepted / clarification / rejected → appointment and modality slot → patient arrival / identity verification → modality worklist → acquisition → DICOM transfer and validation → radiologist worklist → interpretation → structured/free-text report → review/sign-off → authorized release → referring clinic/patient delivery → payment/settlement/reconciliation`.

### RIS requirements
- unique referral/order and accession identifiers;
- patient identity matching and duplicate detection;
- indication, modality, requested protocol, priority and referring professional;
- scheduling, preparation instructions and consent;
- queue position, assignment, SLA and cancellation/rebook reasons;
- traceable study-to-referral link;
- report status and correction/addendum history.

### PACS / DICOM requirements
- DICOM study/series/instance metadata and stable identifiers;
- secure DICOM receive/store/query/retrieve and modality worklist integration where supported;
- transfer validation, retry queue, duplicate handling and failed-transfer alerts;
- image viewer with series navigation, window/level, zoom/pan, measurements, annotations and comparison where clinically appropriate;
- role-scoped study access, audit of viewing/export and retention controls;
- report-to-study linkage and controlled release;
- interoperability and conformance testing against actual modalities and DICOM endpoints.

A generic image upload, referral attachment or report form is **not** a full PACS. Do not label RIS/PACS complete until real DICOM storage, query/retrieve, modality worklist, viewer, transfer reliability and modality acceptance tests exist.

### Equipment and employees
- equipment inventory, modality, serial/asset identifier, room, service status, maintenance/calibration dates and downtime reason;
- utilization and reservation;
- staff credential/role, shift, modality authorization and availability;
- work reassignment with audit history.

### Finance
- service price snapshots and payer/source;
- invoice/payment status, commissions/platform fees if applicable;
- settlement and payout reconciliation;
- refunds/adjustments with reason and original transaction link;
- revenue by modality, service, branch and period.

## 3.2 Medical Laboratory OS — specimen traceability and controlled result release

**Primary users:** laboratory owner/director, reception/accession staff, phlebotomist/sample collector, laboratory technician, quality controller, validating specialist, cashier/finance.

### Owner / command center
- orders awaiting acceptance;
- patients/samples expected today;
- specimens awaiting collection, receipt or routing;
- rejected / insufficient / mislabeled samples;
- processing queues and analyzer downtime;
- turnaround-time breaches;
- results awaiting QC, validation or release;
- critical values awaiting communication;
- QC/calibration alerts;
- outstanding invoices and settlements.

### Main navigation
`Today · Orders · Patients/Clients · Collection · Specimens & Barcodes · Worklist · Processing · Results · Validation/Release · Quality Control · Tests & Panels · Equipment · Staff · Finance · Analytics · Settings`

### Canonical specimen workflow
`Test order → identity/clinical validation → patient preparation → collection appointment / walk-in → specimen collection → barcode/accession → receipt scan → acceptance/rejection with reason → aliquot / container routing → processing → analyzer/manual result entry → QC and plausibility checks → technical validation → authorized clinical verification → result release → secure delivery to authorized requester/patient → invoice/payment/settlement`.

### Barcode and traceability requirements
- unique accession number and specimen/container barcode;
- label generated from canonical order and patient identity, never from free-form text;
- scan at collection, receipt, aliquot, department handoff, processing, QC, verification and release as applicable;
- chain-of-custody event with actor, timestamp, workstation/location and state;
- rejection, recollection, insufficient volume, hemolysis, contamination, transport excursion and relabeling reasons;
- specimen parent/child and aliquot relationships;
- no status change without the necessary scan/evidence when the policy requires it;
- complete reconstruction of “who handled this sample, when, where and why”.

### Processing and result requirements
- test catalog, panels, method, sample type, reference ranges and units;
- age/sex/patient-context-aware reference rules only where clinically validated;
- analyzer/manual result provenance;
- abnormal / critical flags, delta checks and validation notes;
- internal QC, external quality assessment, calibration and instrument maintenance;
- controlled corrected/amended results: preserve the prior released result, author, reason and recipient notification;
- dual verification / authorized release rules based on test and role;
- critical result escalation with recipient, time and acknowledgement;
- TAT monitoring and exception reason.

### Security and integration
Only authorized staff see the minimum patient information required for their task. HL7/FHIR and analyzer interfaces must be versioned, validated, retriable and audited; they must not silently create duplicate orders or overwrite released results.

A stage list ending in `verified` is not by itself a complete LIS. Barcode evidence, chain of custody, QC/calibration, validation, result amendments and release audit are mandatory proof.

## 3.3 Dental Laboratory OS — production, quality and delivery

**Primary users:** lab owner/director, coordinator/intake, designer/CAD technician, production technician, QC manager, courier/logistics and finance.

### Owner / command center
- incoming and incomplete cases;
- accepted cases with deadlines and capacity;
- production by department / workstation / technician;
- cases at risk of missing the clinic appointment;
- work awaiting QC;
- remakes by reason/cost/owner;
- dispatch/pickup due today and delivery exceptions;
- outstanding invoices, costs and margin by case/client.

### Main navigation
`Today · Inbox · Cases · Production Board · Design/CAD-CAM · Workstations · QC · Remakes · Shipping/Delivery · Clients · Services & Pricing · Materials/Inventory · Invoices · Finance · Analytics · Staff · Settings`

### Canonical case workflow
`Clinic order → identity/file/specification completeness → clarification if incomplete → lab acceptance / reject with reason → due date and capacity planning → department/technician assignment → design → manufacturing → interim checks → final QC → ready for dispatch → delivery/pickup tracking → proof of delivery → invoice → payment/settlement/reconciliation → clinic feedback`.

### Work order content
- requesting clinic, branch and authorized clinician;
- minimal patient identifier required by the work;
- teeth / units / restoration type and construction;
- material, shade, margin, occlusion, contacts and clinical notes;
- required scan/photo/impression files with version and provenance;
- expected delivery date, appointment dependency and priority;
- linked design/manufacturing files and remake lineage.

### CAD/CAM and production
- controlled upload and validation of STL/PLY/OBJ and other supported formats;
- scan/design version history and source linkage;
- milling/printing/manufacturing queue and workstation state;
- material/lot consumption where traceability is required;
- technician assignment, operation timestamps and rework state;
- capacity and deadline forecasting.

### QC, remake and delivery
- checklist by product/case type;
- QC result, responsible approver, measurements/photos and note;
- failed check creates a remake/repair request with reason, authorization, responsibility and cost treatment;
- preserve original case and all remake versions; do not overwrite the first failed attempt;
- clinic approval/rejection feedback where required;
- shipping method, carrier, tracking ID, dispatch timestamp, proof of delivery and recipient;
- pickup handoff evidence;
- delivery notification to clinic and durable timeline.

### Finance
- service price snapshot and case-level cost;
- invoice, tax/document status where required;
- payment allocation, settlement, payout and reconciliation;
- remake charge / warranty / responsibility treatment;
- gross margin by case, technician, service and clinic.

A production board plus QC checklist is a strong foundation, but it is not a complete dental-lab business until remake authorization, dispatch/proof-of-delivery, independent pricing/invoicing and settlement/payout close-out are proven.

## 3.4 Marketplace / Supplier OS — commerce and fulfillment

Separate experiences are required for:
- public buyer / clinic purchasing;
- supplier owner/manager;
- warehouse/picker/packer;
- delivery/fulfillment operator;
- finance and platform operations.

### Supplier command center
- orders awaiting acceptance;
- pick/pack queue and dispatch due;
- stockouts, low-stock and reservation conflicts;
- orders blocked by address/payment/verification;
- delivery tracking exceptions;
- return/refund requests;
- promotions ending and price anomalies;
- payout readiness and reconciliation discrepancies.

### Main navigation
`Today · Catalog · Products & Variants · Prices · Inventory/Warehouses · Orders · Picking & Packing · Delivery/Fulfillment · Customers · Promotions · Returns & Refunds · Finance/Payouts · Analytics · Team · Company Profile/Verification · Settings`.

### Product and stock
- canonical product/SKU, manufacturer, category and clinical/product attributes;
- variants, units, packaging, images/documents and compatibility;
- price/currency, price history, minimum order and offer rules;
- stock by warehouse/location, reservations, movements, receipts, write-offs and cycle counts;
- catalog moderation, company verification and public listing state;
- stock and availability must be sourced from inventory records, not a client-side count.

### Order and delivery workflow
`Cart → checkout validation → order/payment pending → accepted by seller → stock reserved → picking → packing → handoff to carrier/courier → in transit → delivered with proof → completed`.

Exception paths: partial fulfillment, seller rejection, stockout, delivery failure, customer cancellation, return, refund, chargeback and dispute. A multi-seller order must preserve seller-level allocations and fulfillment rather than pretending all items belong to one seller.

### Returns / refunds
- request reason, evidence/media, items/quantities and order linkage;
- eligibility and time policy;
- return merchandise authorization (RMA), pickup/return shipment;
- inspection and disposition (restock, damaged, warranty, reject);
- partial/full refund state and payment-provider evidence;
- stock, seller payable, platform fee and buyer balance adjustments;
- customer notifications and full event history.

### Finance and payouts
- gross sales, discounts, delivery, fees, tax and seller net amounts;
- supplier/platform split, order-level and item-level allocation;
- refunds/chargebacks and reversals linked to original sale;
- settlement only from verified financial events;
- payout request, approval, transfer evidence and reconciliation;
- daily/period closing and exception handling.

### Buyer UX
Search by clinical need/category/brand, compare trusted products/sellers, see stock and delivery promise, checkout without clinic SaaS onboarding, track orders, download receipts, raise a return and contact the seller. Never require a user to create a clinic just to browse or buy.

## 3.5 Academy OS — owner, lecturer, group and student

The academy operator and learner are two separate workspaces backed by the same account and canonical course/enrollment records.

### Academy owner command center
- active courses and publication readiness;
- cohorts/groups starting soon;
- enrollments and capacity;
- learner inactivity / at-risk progress;
- sessions awaiting attendance close-out;
- assignments/exams awaiting grading;
- certificate issuance queue;
- revenue, refunds, lecturer shares and payouts;
- instructor workload and schedule clashes.

### Main navigation
`Today · Courses & Versions · Cohorts/Groups · Students · Lecturers · Schedule · Attendance · Lessons & Materials · Assignments · Exams/Assessment · Certificates · Sales & Purchases · Finance/Payouts · Analytics · Team · Settings`.

### Course lifecycle
`Draft → content/learning outcomes configured → price/access policy configured → reviewed → published → versioned → enrolled learners → delivered → assessment → completed → credential issued`.

### Groups/cohorts
- cohort, intake, start/end, capacity and prerequisites;
- assigned lecturers/assistants and substitute coverage;
- timetable, live/onsite sessions and attendance;
- enrollment source and payment status;
- assignments, grading, feedback and due dates;
- progress and at-risk student alerts;
- cohort-level analytics without exposing students to one another.

### Assessment and credentials
- exam version, attempt limits, time window, pass mark and rubric;
- durable attempt, score, grader, feedback and appeal/correction history;
- attendance/completion prerequisites;
- certificate issuer, immutable number, verification code, issue date, expiry/revocation policy;
- public verification returns only credential-safe facts;
- payment does not automatically mean completion; exam pass alone must not imply state accreditation.

### Economics
Course sales, discounts, refunds, platform fee, academy revenue, lecturer share, payout readiness, payment references and reconciliation must map to the shared ledger. Changing a course price must never rewrite a learner's historical purchase price.

### Student and lecturer personal spaces
A student sees only their own purchased/granted courses, learning player, tasks, schedule, progress, exam attempts, certificates and purchase history. A lecturer sees only assigned courses/cohorts and learners they are authorized to manage, plus their own earnings. Neither role is forced into the academy owner dashboard.

## 3.6 Employer / Career OS — recruitment through employment

The employer workspace and candidate's personal career space must remain distinct but linked through durable, attributable events.

### Employer command center
- published, draft and expiring vacancies;
- incoming applications and source;
- candidates waiting for review;
- interviews today and candidate responses;
- offers awaiting response / expiring;
- employment documents awaiting signing;
- onboarding tasks and recruitment funnel metrics.

### Main navigation
`Today · Vacancies · Candidate Search · Applications/Pipeline · Invitations · Interviews · Offers · Contracts/Signing · Hired Staff · Onboarding · Analytics · Team · Legal/Settings`.

### Canonical hiring workflow
`Vacancy draft → legal/organization approval → publication → candidate discovery/application → screening → interview scheduling → interview feedback → versioned offer → candidate response → contract preparation → EDS/signature verification → employer authorization → hired record → onboarding`.

### Candidate-origin and employer-origin are different
- application submitted by the candidate;
- invitation sent by an employer;
- accepted invitation;
- scheduled interview and candidate response;
- formal job offer and response;
- employment contract with signature evidence;
- actual hire and onboarding.

Each event shows who initiated it, which organization/vacancy it refers to, when it happened and the candidate-visible explanation. The candidate sees closed vacancies and historical events without losing their history. Resume discovery requires active publication/consent; a recruiter cannot bypass it using a guessed ID.

### Contract and onboarding
A job offer is not an employment contract. Contract version, employer/legal identity, candidate, terms, signatories, EDS/provider verification, signed timestamp, document hash, revocation/correction and archive are separate. A UI checkbox or uploaded PDF without verified signature evidence is not EDS signing. Hiring and employee onboarding occur only after the required authorization and document process.

## 4. All other DentVision cabinets are in scope

The standard is not limited to the six areas above. Apply the same experience law to:

| Existing cabinet / experience | Required operating focus |
|---|---|
| Clinic owner / director | Today, staffing, chair utilization, revenue, branches, exceptions, approvals |
| Doctor / clinician | Schedule, patient, case, odontogram, treatment plan, diagnostics, lab, documentation |
| Reception / administrator | Check-in, waiting room, calendar, reminders, payments, handoff |
| Assistant / nurse | Assigned room, patient preparation, procedure support, stock and task checklist |
| Cashier / finance | Receipts, invoices, payment methods, refunds, cash close and reconciliation |
| Patient / buyer | Appointments, treatment explanations, results shared with them, payments, messages, purchases |
| Professional profile | Credentials, portfolio, consent, availability, learning and career |
| Lecturer / student | Course delivery vs personal learning, assignment and credential views |
| Community | Feed, professional connections, discussions, reporting, moderation and privacy |
| Platform superadmin / support | Organization verification, support queues, risk, abuse, audit, service health and governed controls |
| BI / Finance Hub | Role-appropriate measures, definitions, drill-down, ledger traceability and reconciliation |
| AI Workspace | Intent, active-context awareness, task execution, approval queue, citations/source links, undo/history and audit |

The same person may hold multiple roles, but the app must never mix another organization's patient data, another candidate's resume, another student's learning, or another seller's finance into the current workspace.

## 5. Cross-cabinet handoff contracts

A workflow that crosses organizations must produce explicit handoff evidence.

| From → To | Required handoff |
|---|---|
| Clinic → Diagnostic center | Authorized referral, patient/branch context, indication, service, priority, attachments, requested date |
| Diagnostic center → Clinic | Study reference, verified report, signer, status, delivery event and settlement reference |
| Clinic → Medical laboratory | Lab order, tests/panels, specimen instructions, responsible clinician and consent |
| Medical laboratory → Clinic | Accession/specimen status, verified result, critical alerts, release actor and audit |
| Clinic → Dental laboratory | Authorized case, tooth/specification, shade/material, scans/files and due date |
| Dental laboratory → Clinic | QC result, remake/delay events, delivery proof, invoice and settlement reference |
| Supplier → Buyer | Seller acceptance, stock reservation, tracking, proof of delivery, invoice and return channel |
| Academy → Student | Purchase/grant entitlement, course version, schedule, progress and issued credentials |
| Employer → Candidate | Invitation/interview/offer/contract as distinct, attributable events and candidate response |
| AI → Any cabinet | Draft/proposed action, policy check, user approval when required, execution result and audit |

The handoff must be idempotent, scoped, durable and visible to the next authorized participant. A shared notification cannot grant data access by itself.

## 6. Required audit method for every cabinet

For every existing workspace, audit the complete loop rather than evaluating a screenshot in isolation:

1. Discover entry route and correct audience.
2. Authenticate or allow public discovery where appropriate.
3. Select/create/join organization only when required.
4. Select branch and scoped role.
5. Verify contextual home and permitted navigation.
6. Open the primary queue and find a real item.
7. Open detail and confirm linked entities and history.
8. Execute the main happy path.
9. Execute rejection/cancel/redo/exception path.
10. Refresh, log out/in and switch organization; verify persistence.
11. Verify notification, assignment and cross-cabinet handoff.
12. Verify payment, invoice, refund, settlement or payout where relevant.
13. Verify audit and actor identity.
14. Verify unauthorized role, other-tenant ID, branch mismatch and expired/revoked access are denied.
15. Verify desktop, narrow mobile, touch targets, loading/empty/error/offline/resume states.
16. Verify AI uses only the active scope and does not bypass protected actions.

### Evidence levels

- **E0 — Listed:** route, tab or model exists.
- **E1 — Screened:** UI is usable and has meaningful states.
- **E2 — Persisted:** backend state and refresh/re-entry are correct.
- **E3 — Secure:** positive and negative role/context/tenant tests pass.
- **E4 — Operational:** external integration/provider/device and real operator workflow are verified.
- **E5 — Released:** exact-head CI/E2E/visual/mobile gates pass and production/legal/data operations are separately approved.

A cabinet cannot be declared complete from E0/E1. Source-level implementation, test evidence and external readiness must be reported separately.

## 7. Priority and release gates

### P0 — Trust and safety
- organization/branch/role isolation;
- minimum necessary data access and patient/candidate/student privacy;
- correct state machines and audit;
- verified payments/signatures/results;
- backup/recovery/retention and safe migration gates.

### P1 — Daily usability
- context header and clear navigation;
- Today/Command Center and primary work queue;
- complete item detail and next action;
- search, filter, assignment, due date and notification;
- loading/empty/error/offline/resume behavior;
- mobile daily workflow.

### P2 — Domain completeness
- modality/analyzer/CAD-CAM/carrier/calendar/provider integrations;
- QC, validation, remake, refund, delivery and settlement loops;
- team scheduling, productivity and analytics;
- exports and interoperability.

### P3 — Optimization
- advanced automation and AI-assisted prediction;
- workload balancing and smart recommendations;
- personalization, shortcuts and saved views;
- deeper cross-organization analytics.

Do not use P3 work to conceal missing P0/P1 guarantees.

## 8. Current source snapshot — 2026-11-20

This is a read-only classification of existing source evidence. It is not a production readiness statement.

| Cabinet | Confirmed in source | Still required / not release-certified | Current classification |
|---|---|---|---|
| Diagnostic center | Organization-scoped referral/worklist; manager acceptance and scheduling; patient arrival/acquisition; modality assignment; assigned-radiologist signature; append-only signed versions with signer provenance, reasoned amendments and re-delivery; owner/manager/team workflows; operational vs clinical card projections; role-separated clinical/file permissions; S3 multipart attachments and audited five-minute links; Part 10 DICOM validation and indexed Study/Series/SOP metadata linked to referral files; paid-referral commission settlement; active-context scoped partner settlement list and idempotent Kaspi QR payment-link request with audit | DIMSE C-STORE/C-FIND/C-MOVE, DICOMweb QIDO/WADO/STOW, PACS/VNA archive and decoded viewer/volume rendering, modality worklist delivery, Structured Report conformance, malware scanning/retention, calibration/maintenance, active billable-branch subscription enforcement, mobile/operator acceptance and exact-head release evidence | PARTIAL |
| Medical laboratory | Separate workspace/routes; scoped technician/QC/validator/doctor capabilities; complete order-bound result entry; independent QC and validator release; failed-QC rework with archived prior results; separate doctor interpretation; candidate happy/exception-path E2E | Barcode/accession and scan evidence, full chain of custody and aliquots, QC/calibration programme, analyzer/equipment integration, critical-result acknowledgement, controlled amendment notification, settlement, mobile and exact-head production evidence | PARTIAL |
| Dental laboratory | Independent partner workspace, canonical LabOrder ownership, production stages, technician assignment and manager-controlled six-point QC with remake state | Closed-loop remake authorization/clinic feedback, dispatch/tracking/proof-of-delivery, independent pricing/invoices and payment/settlement/payout/refund reconciliation | PARTIAL |
| Marketplace / supplier | Public Shop, catalog, product/order primitives, supplier workspace tabs for sales/stock/returns/promotions/analytics/catalog/profile, checkout and refund-related server logic | Full verified-company onboarding, multi-seller allocation/fulfillment, real carrier delivery evidence, complete returns/RMA and seller/platform settlement/payout reconciliation | PARTIAL |
| Academy / lecturer | Course catalogue, course and enrollment records, lecturer workspace for courses/analytics/profile, payment settlement foundation | Academy owner operations for cohorts/groups, rosters, timetable, attendance, assignments/grading, durable assessments/certificates, refunds and lecturer payout reconciliation | PARTIAL |
| Student | Personal My Learning page and learning entitlement / assessment / certificate work on the current candidate branch | Exact-head CI, runtime and E2E verification; complete cohort calendar, homework, purchase/refund history and access-policy lifecycle | CANDIDATE IMPLEMENTATION |
| Employer / candidate | Employer organization/context, vacancies and application pipeline on main; separate invitations/interviews/offers and Career OS are being added on the current candidate branch | Formal contract/document/signature/EDS verification, hire and employee onboarding, vacancy lifecycle and final role/consent/mobile E2E | PARTIAL / CANDIDATE EXTENSION |
| Clinic / doctor / patient / reception / finance / admin / BI / community / AI | Existing route, module and model foundations | Each cabinet must pass the same full-loop audit; route existence is not acceptance evidence | AUDIT REQUIRED PER ROLE |

The generated System Map is an inventory, not a product-completeness score. Its 2026-11-20 main snapshot lists 69 mounted routers, 703 unique route handlers, 665 registered routes, 97 routes without a detected web/mobile consumer and 150 Prisma models. These counts do not demonstrate the end-to-end behavior or usability of the corresponding cabinets.

## 9. Acceptance gate: “Convenient and complete”

A cabinet passes only when a representative user can complete the main task without assistance and without leaving the active workspace unnecessarily.

For every core workflow, tests must cover:

- correct user/context entry;
- primary happy path;
- invalid or incomplete input;
- rejection/cancellation/redo;
- duplicate/retry/idempotency;
- stale/offline/reload recovery;
- other organization/branch/user access denial;
- notifications and linked workspace handoff;
- finance/document/result correctness;
- audit history;
- keyboard/accessibility and mobile use;
- AI suggestion versus authorized execution boundaries.

The acceptance report must identify role, organization type, branch, scenario, data fixture, expected state, actual state, evidence link and unresolved defect. “Looks good” is not an acceptance result.

## 10. Standing implementation instruction

For future DentVision work:

1. Read Master Spec v5.0 and the current Execution Plan first.
2. Identify the target role, active context and existing canonical entities.
3. Inspect the current route, page, API, schema, tests and related domain contracts.
4. Write the complete user journey before changing UI.
5. Reuse shared shell, design tokens, primitives, event/finance/audit infrastructure.
6. Do not add duplicate records or fake integrations to imitate completeness.
7. Implement the main flow and exception path together.
8. Add authorization, persistence, notification and negative tests at the same time.
9. Update this document / Execution Plan / System Audit with verified evidence and status.
10. Keep incomplete cabinets marked PARTIAL until their exact-head release and external readiness gates pass.

**Persistent product priority:** every cabinet that exists in DentVision must be intuitive for its intended role, operationally complete for its domain, safe across organization boundaries and genuinely usable on mobile. This requirement remains active across future sessions and must be re-read before new cabinet work.

### Diagnostic partner analytics and financial-only access (2026-12-04)

- The `/diagnostics/statistics` destination is role-aware. Center operators with `diagnostics.read` and laboratory operators with `lab.read` may use scoped operational referral statistics.
- A partner finance role with `billing.read` and `analytics.read`, but without the corresponding clinical read permission, must not call the referral-list endpoint to calculate analytics. It receives settlement aggregates from the active organization scope instead: accrued commission, paid commission, outstanding commission and referral counts by settlement period.
- The finance-only view must not expose patient identifiers, referral details or clinical results. Backend `GET /diagnostics/settlements` is the authorization boundary and derives owner scope from the active workspace; client-supplied owner IDs must not widen access.
- Query keys include active organization, branch and role context so cached data from a previous context cannot be reused after workspace switching.
- For the clinic workspace, `analytics.read` alone must not expose diagnostic statistics derived from the referral list. Clinic diagnostics statistics and the referral-list/detail/dashboard APIs require `diagnostics.read` in the active clinic role. A clinic finance role without that capability is directed to its Finance/BI workspace and never triggers a patient/referral query from the diagnostics statistics page.



### 2026-12-09 — partner navigation convergence (PR #355)

**Product decision / target interaction model**
- A confirmed active organization is identified once in the global header selector: organization name/type, scoped role and selected branch. The same partner identity card must not be repeated in the sidebar.
- The partner sidebar owns desktop section navigation. Its pinned **«Мой раздел»** item returns to the active role's canonical home/queue and preserves the mobile/E2E return affordance **«Открыть рабочий кабинет»**. Cross-ecosystem items remain under **«Ещё в DentVision»**, but exact paths already present in the active role menu are deduplicated.
- The mobile navigation drawer uses the same role-first route list as the desktop sidebar. Do not repeat those same workspace routes in page-local horizontal tab bars; retain only local filters and controls. The fixed bottom bar is reserved for high-level destinations such as AI, Cabinet, More and a distinct permissioned diagnostics entry; the same AI destination must not also appear in the mobile drawer. Marketplace, learning, jobs and community remain secondary after sign-in.
- Diagnostic-centre and laboratory partner workspaces no longer render a second DiagnosticsLayout top navigation or a generic organization/context action bridge when no patient/case context exists. Clinical patient/case context remains visible when it is actually supplied.
- A shared diagnostics shell may open from a server-confirmed active `DIAGNOSTIC_CENTER` membership with `diagnostics.read/manage`, or a confirmed medical/dental laboratory membership with `lab.read/manage`, even if the legacy global page list omitted the generic `diagnostics` page. This fallback is scope-bound; stale/global permissions do not grant another organization's shell. The backend remains authoritative for records and operations.

**Implementation checkpoint on the single existing branch**
- Changes remain on `feature/medical-lab-role-queues-20261204` → PR #355 → `main`; no new branch, merge, direct main write or force-push.
- Sidebar: suppress duplicate partner context card, pin role home, deduplicate shared ecosystem destinations, keep the accessible active-cabinet return test id/label.
- Partner pages: supplier, lecturer, academy owner, diagnostic centre, dental lab and medical lab local navigation is shown only for compact shell. It is not a second desktop menu.
- Diagnostics layout: hide its second top menu for a selected diagnostic-centre/laboratory organization, and show the generic context bridge only when a patient/case context exists.
- Scoped route shell guard: added explicit tests for diagnostic-centre and all medical/dental laboratory scope aliases; billing-only roles without lab/diagnostics read permission and unselected/clinic contexts remain denied.
- Front-desk page contract: corrected the unit test to reflect the actual backend `RECEPTIONIST` page allowlist. The menu intentionally does not expose the general Documents page; no permission was added to make the test green.
- Regression coverage: partner navigation hierarchy, responsive compact-shell switching, one global workspace switcher, active cabinet return affordance, duplicate path suppression and scope-bound DiagnosticsLayout access.

**Visual/E2E evidence and limitation**
- Screenshots inspected from the 2026-12-09 role visual artifacts on ancestor SHA `0881792142210fd3159839f596b0447f151afe02` show the concrete duplication: supplier and academy have the same sections in sidebar and page tabs; diagnostic centre has sidebar + DiagnosticsLayout top nav + in-page tabs + repeated context/actions. The same visual pack contains a dental-lab owner capture with a rendered sidebar/header but an empty main content area (zero headings/controls in the main pane). This is recorded as a defect signal, not proof that the latest code still fails.
- E2E run `48373129667` on ancestor SHA `19d9d15422f8882996b48aa36c3f70f30f5fb1b2` was cancelled when newer commits were pushed; it produced no current role/mobile visual evidence. Its frontend lint, backend lint and typecheck/build steps had succeeded, but `npm test` failed before the follow-up test corrections. No exact-head visual acceptance is claimed for the current branch checkpoint.
- Re-run browser UX, mobile design, role/context design, visual-agent screenshots and full unit test suite on the resulting branch HEAD. Compare desktop 1440, tablet 820, phone 390 and short landscape; explicitly verify supplier, academy owner, lecturer, employer owner/recruiter/viewer, diagnostic owner/finance, medical-lab roles, dental-lab owner/QC/technician/finance, branch switching, profile → cabinet return and denied-tab fallback.

**Status:** navigation consolidation is implemented in code but awaits exact-HEAD CI and visual acceptance. RB-035 and overall release readiness remain OPEN / NOT READY. No production/staging data, PHI, secrets, payment provider, migration or production deployment was accessed or changed.


### 2026-12-09 addendum — finance-only partner workspace navigation

- Route access is aligned with the active partner role's domain: diagnostic-centre finance may enter the scoped shell with `billing.read/manage`; medical/dental laboratory finance may enter with `billing.read/manage`. The exception is permitted only for an active, server-confirmed partner scope of the corresponding type. A clinic or unselected/global context cannot inherit this exception.
- The dental-lab `lab_finance` role has no production `lab.read`. Its cabinet no longer requests the production dashboard as a prerequisite for finance. The dashboard query is enabled only for production/QC/shipping capabilities; a finance-only workspace uses the active organization's name and its scoped finance API, and does not render production KPIs or production-queue content.
- Added regression coverage for finance-only shell admission and denial in non-partner contexts, plus the rule that `lab_finance` must not load the production dashboard while owners/couriers with operational duties may.
- Employer viewers no longer receive the general public Jobs market shortcut in their secondary menu; their primary surface remains hiring status. Recruiter/owner workflows keep the job-market route when their scoped menu grants it.
- These corrections are on the same existing PR #355 integration branch. They do not grant production or clinical access to finance roles and do not alter backend resource/action authorization.
- Exact-head Quality Gate/CI and visual E2E have not yet completed after the latest code commits. Ancestor checks and 2026-12-09 visual screenshots remain historical evidence, not current acceptance. RB-035 and release readiness remain OPEN / NOT READY.


### 2026-12-11 — Branch selector: context label first, branch inventory on demand

- The global workspace control shows one confirmed organization/type/role/selected-branch identity. Its selected branch name/code comes from the authenticated IAM context read model, not from downloading every branch on each route.
- The full branch inventory is loaded only after the user opens the selector. Closing the menu or navigating between routes must not trigger an unnecessary branch-list request.
- Branch labels are display-only metadata. A name/code never grants a branch, organization or clinic permission; the server still validates membership, active branch state, scope and role when switching context or reading/mutating branch data.
- Branch-scoped users with several valid assignments must see the exact branch in the authenticated token, not the first membership returned by a read-model query.
- Branch-list query cancellation is wired to the React Query signal. A cancelled/stale read must not remain as an orphan request after a workspace switch or query teardown.
- Acceptance: desktop/tablet/mobile selector, current-branch label after reload, multiple assigned branches, menu-open list, switch/reload, unassigned branch denial, cross-organization denial, and the exact-head role/context request-drain gate.
