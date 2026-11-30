# DentVision1 — Full Role & Cabinet Coverage Audit

**Audit date:** 2026-11-30  
**Repository:** `drtamirlan911-cell/DentVision1`  
**Integration branch:** `integrate/jarvis-product-knowledge-20261125`  
**Audit baseline:** `825f00bb2f6d02b0747a4fc5cbb630f48653a321`  
**Source correction:** `e1eb9df2e1779def79378051912b05775664a5d4`  
**Normative sources:** `docs/DENTVISION_MASTER_SPEC.md` v5.0 and `docs/PRODUCT/CABINET_UX_AND_WORKFLOW_STANDARD.md`

## 1. Executive result

The source contains substantially more roles than the current browser role fixture covers. A complete inventory finds:

- **8 canonical clinic roles** in `CLINIC_ROLE_DEFINITIONS`;
- **28 specialized diagnostic / medical-lab / dental-lab roles** in `PARTNER_ROLE_DEFINITIONS`;
- additional supplier, academy, lecturer, employer, patient, student and platform identities;
- **11 legacy/global `UserRole` enum values**, with aliases and organization-scoped roles layered on top.

The browser role-design gate and Visual Agent each now declare **24 sample identities**. Both cover all eight canonical clinic roles (owner, admin, manager, doctor, assistant, receptionist, cashier and accountant), plus student, lecturer, supplier owner, all three employer roles, patient, diagnostic-center owner/operator, medical-lab owner/technician, dental-lab owner/technician, superadmin, support and a clinic-lab technician. This is still a sample rather than the full canonical role inventory. Supplier manager/seller, academy owner, job seeker and most diagnostic/laboratory specialists remain outside the browser matrix. Lecturer uses the dedicated `LECTURER` scope; employer and supplier profiles intentionally start in a base student identity before explicit scoped-workspace switching.

The audit therefore classifies the ecosystem as **PARTIAL / NOT RELEASE-READY**. Existing routes, menus and role-matrix unit tests are not equivalent to full workflow, privacy, mobile and visual acceptance for every role.

## 2. Canonical role inventory

### 2.1 Clinic — 8 roles

| Canonical role | Intended cabinet | Current navigation / capability model | Browser role gate |
|---|---|---|---|
| `OWNER` | Clinic owner / director | Full clinic operations, team, inventory, settings, finance and analytics | Covered |
| `ADMIN` | Clinic administrator | Administrative and operational workflows; no clinical sign-off | Covered |
| `MANAGER` | Branch manager | Branch-scoped operations, staff/stock and analytics | Covered |
| `DOCTOR` | Doctor / clinician | Appointments, patients and clinical records; no general inventory administration | Covered |
| `ASSISTANT` | Assistant / nurse | Assigned patient, front-desk and procedure-support work | Covered |
| `RECEPTIONIST` | Reception / front desk | Calendar, patients, visits, price list and payment handoff; no clinical sign-off | **Covered by dedicated role-design and Visual Agent profiles; full acceptance still pending exact-head CI** |
| `CASHIER` | Cashier | Cash desk and payment operations; no clinic administration | **Covered by dedicated role-design and Visual Agent profiles; full acceptance still pending exact-head CI** |
| `ACCOUNTANT` | Accountant | Organization finance / accounting and analytics; no cash-desk or clinical workflow | **Covered by dedicated role-design and Visual Agent profiles; full acceptance still pending exact-head CI** |

Additional compatibility identities:
- `DIRECTOR` is a backend permission alias to `OWNER`, and navigation treats it as a management role; it has no separate canonical clinic-role definition or dedicated browser profile.
- `LAB` remains a legacy global role and has a separate E2E sample, but is not one of the eight canonical clinic roles.
- Legacy `reception` / `nurse` labels map through compatibility paths; they must not replace testing of canonical `RECEPTIONIST`.

**Confirmed defect:** the clinic navigation resolver recognized `assistant` and `reception`, but not the canonical `receptionist` key. The receptionist consequently produced no clinic navigation groups. Commit `e1eb9df` includes the resolver correction and a regression test. A broader role matrix test now checks that each of the eight clinic roles receives a non-empty contextual menu; exact-head CI remains the authority for the result.

### 2.2 Diagnostic center — 9 roles

| Role | Intended daily surface | Existing role logic | Browser coverage |
|---|---|---|---|
| `diagnostic_owner` | Full center owner / business dashboard | Worklist, referrals, results, calendar, analytics, settings and finance | Covered |
| `diagnostic_admin` | Center administration | Operational queue, permitted management and read-only financial visibility | Unit navigation coverage; no dedicated browser profile |
| `diagnostic_manager` | Branch operations manager | Worklist, schedule and permitted operational/financial views | No dedicated browser profile |
| `diagnostic_operator` | Intake / order operator | Incoming queue and referrals | Covered |
| `radiologist` | Assigned study interpretation | Assigned studies, referrals and results | Unit navigation coverage; no dedicated browser profile |
| `radiology_technician` | Acquisition / technical work | Study worklist and technical handoff | No dedicated browser profile |
| `diagnostic_reception` | Registration | Incoming referrals and read-only billing view | Unit navigation coverage; no dedicated browser profile |
| `diagnostic_finance` | Settlements / finance | Finance, cashier and analytics; no clinical workload | Unit navigation coverage; no dedicated browser profile |
| `diagnostic_quality` | Quality review | Results and quality analytics | Unit navigation coverage; no dedicated browser profile |

The frontend has dedicated role guides, query-backed tabs and capability checks. The server role registry defines branch/assigned/organization scopes. The missing work is full role-specific browser, negative-permission, visual and mobile acceptance for the seven non-fixture roles.

### 2.3 Medical laboratory — 9 roles

| Role | Intended daily surface | Existing role logic | Browser coverage |
|---|---|---|---|
| `medical_lab_owner` | Laboratory owner | Orders/specimens, operations, quality, finance and organization controls | Covered |
| `medical_lab_admin` | Laboratory administrator | Organization operations and permitted administration | No dedicated browser profile |
| `medical_lab_manager` | Branch manager | Branch operations and read-only finance where granted | No dedicated browser profile |
| `medical_lab_reception` | Sample/order intake | Order reception and read-only billing | Unit navigation coverage; no browser profile |
| `medical_lab_technician` | Lab technician | Assigned specimen processing and result entry; no finance by default | Covered |
| `medical_lab_validator` | Result validator | Verification / controlled release | No dedicated browser profile |
| `medical_lab_doctor` | Laboratory doctor | Clinical interpretation and confirmation | No dedicated browser profile |
| `medical_lab_finance` | Finance specialist | Finance-only surface | Unit navigation coverage; no browser profile |
| `medical_lab_quality` | Quality / audit | QC and audit surface | No dedicated browser profile |

The component derives finance read/manage capabilities from the server's medical-lab capability endpoint. It separately protects payout mutations with `finance.manage`. That split is preferable to using a role label as a substitute for permission.

### 2.4 Dental laboratory — 10 roles

| Role | Intended daily surface | Existing role logic | Browser coverage |
|---|---|---|---|
| `dental_lab_owner` | Laboratory owner | Production, QC, staff, shipping, materials, finance and settings | Covered |
| `dental_lab_admin` | Laboratory administrator | Operational and permitted management tabs | No dedicated browser profile |
| `dental_lab_manager` | Branch production manager | Production, QC, team/assignments, shipping and finance via explicit lab role policy | Unit navigation / capability coverage; no browser profile |
| `lab_coordinator` | Clinic communication / order coordinator | Branch-visible orders, coordination and bounded status changes | No dedicated browser profile |
| `dental_technician` | Assigned production technician | Assigned work and permitted production status transitions | Covered |
| `cad_designer` | Assigned digital design | Assigned design / production work | No dedicated browser profile |
| `ceramist` | Assigned ceramic production | Assigned production work | No dedicated browser profile |
| `orthodontic_technician` | Assigned orthodontic production | Assigned production work | No dedicated browser profile |
| `qc_specialist` | Quality-control specialist | QC queue and results; no finance/team administration | Unit navigation / capability coverage; no browser profile |
| `lab_finance` | Finance specialist | Finance-only surface and payout capability | Unit navigation / capability coverage; no browser profile |

The dental-lab frontend capability resolver and backend `labPlatform.authorization` both recognize manager, technician, logistics, coordinator, QC and finance role families. The manager's broader operational powers are enforced by the lab-specific authorization helper; do not infer them from the generic clinic permission matrix.

### 2.5 Supplier / seller — separate legacy/scoped role family

Current source recognizes:
- `supplier.owner` — owner; finance and team management;
- `supplier.manager` — manager; finance and operational write access, but no owner-only team controls;
- `supplier.seller` / `seller` — seller; operational sales/catalog/stock/returns views without owner-only team controls;
- `supplier_rep` — supplier representative compatibility identity.

The `SupplierWorkspace` has URL-backed tabs for orders, stock, returns, ads, analytics, catalog, profile, finance and team. The route validates the requested tab after the role is loaded; finance is limited to owner/manager, team to owner, and write capability to owner/manager. Supplier owner is now a browser/Visual Agent sample and exercises explicit scoped-workspace switching. Supplier manager and seller still lack dedicated end-to-end identities, so their real organization switch, tab rendering, mutation restrictions, finance restrictions and mobile layout remain unverified.

### 2.6 Academy / lecturer / student

- `academy_owner`: first-class organization context derived from academy ownership; owns course, learner and team administration.
- `lecturer`: separate `LECTURER` workspace; invitation-based academy membership and its own courses, analytics, finance and profile tabs.
- `STUDENT`: global learning identity; personal `/school` surface and course entitlements.

Lecturer is now present in both browser matrices and uses its dedicated `LECTURER` organization context. Academy owner is still absent as a browser role. The academy owner page currently exposes three operational tabs: **courses, students and team**. Other advertised sections (content, assessments, certificates, schedule and finance) display a message that they are not fully connected to the workspace. They must remain classified as **partial**, not as completed merely because their names appear in navigation or section-title metadata. Student has a role fixture and Visual Agent journey.

### 2.7 Employer / candidate

- `employer_owner`: owner / hiring controls;
- `employer_recruiter`: candidate pipeline and assigned-vacancy work;
- `employer_viewer`: read-only vacancy / hiring monitoring.

The employer route has role-specific guidance and publication checks. Unit tests cover recruiter and viewer navigation. **None of the three employer roles has a dedicated profile in the current role-design or Visual Agent arrays.** The business-owner tests exercise organization onboarding, not the complete owner/recruiter/viewer hiring journey.

`CareerWorkspace` exists with overview, applications, invitations, interviews, offers and resume views. However, `job_seeker` is only recognized by the presentation-level personal-home helper; it is not a value in the backend `UserRole` enum, the scoped role-label map or the seeded canonical role definitions in this snapshot. There is no dedicated job-seeker E2E/visual identity. Treat the career surface as implemented for an authenticated professional profile, but its role provisioning and candidate-specific acceptance as **not yet proven**.

### 2.8 Patient, buyer, community and platform staff

| Identity / role | Current entry | Current browser coverage |
|---|---|---|
| `PATIENT` | `/patient-portal`; personal clinical and appointment context | Role-design and Visual Agent sample |
| Buyer / marketplace user | `/shop`, checkout and personal orders; commonly overlaps patient/global account | Patient's Shop journey is sampled; full buyer checkout/returns matrix is not proven by that alone |
| `STUDENT` | `/school` | Role-design and Visual Agent sample |
| `SUPERADMIN` | `/admin` plus governed platform tools | Role-design and Visual Agent sample |
| `SUPPORT` | `/help`, support and analytics | Role-design and Visual Agent sample |
| `DEVELOPER` / `platform_admin` aliases | Compatibility labels / support mapping, not a separately proven cabinet | No distinct browser profile |
| Community participant | `/community` as an ecosystem feature | Public feed journey exists; no separate community-only role/cabinet contract is registered |

The Prisma `UserRole` enum currently contains 11 values: `OWNER`, `DOCTOR`, `ASSISTANT`, `ADMIN`, `CASHIER`, `LAB`, `MANAGER`, `STUDENT`, `SUPERADMIN`, `SUPPORT`, `PATIENT`. Scoped clinic and partner `PersonRole` assignments provide the additional specialized roles listed above.

## 3. Actual automated coverage versus inventory

### 3.1 Browser role-design gate

The current `e2e/tests/role-design-gate.spec.ts` declares **24 seeded identities**: `owner`, `admin`, `cashier`, `accountant`, `receptionist`, `doctor`, `assistant`, `manager`, `regular/student`, `lecturer`, `supplier-owner`, `employer-owner`, `employer-recruiter`, `employer-viewer`, `patient`, `diagnostic-owner`, `diagnostic-operator`, `medical-lab-owner`, `medical-lab-tech`, `dental-lab-owner`, `dental-technician`, `superadmin`, `support`, and `clinic-lab-tech`.

The gate checks declared/discovered routes and security boundaries at its main desktop project, and samples responsive journeys at other sizes. It includes the supplier owner and all three employer roles, but not supplier manager/seller, academy owner, job seeker or all specialist roles in the 8 + 28 scoped-role registries.

### 3.2 Visual Agent

`e2e/tests/visual-agent.spec.ts` now declares **24 identities**, including separate cashier, accountant and receptionist journeys, supplier owner, lecturer, all three employer roles, patient, diagnostic and laboratory representatives. It captures screenshots and runtime checks for declared journeys at desktop, tablet and mobile viewports. The lecturer uses the dedicated `LECTURER` context; supplier/employer profiles start in their global student identity and explicitly switch into the scoped organization. The current matrix still does not cover supplier manager/seller, academy owner, job seeker or most diagnostic/laboratory specialists.

### 3.3 Business and organization-owner journeys

- `business-owner-journeys.spec.ts` covers new-account/partner onboarding, clinic staff flows and creation of supported organization types. Creation success does not test every invited role's own cabinet.
- `organization-owner-lifecycle.spec.ts` covers owner creation, staff lifecycle, invitations, branch management and clinic archive behavior. It is not an employee-role matrix for each vertical.
- `workspaceNavigation.test.ts`, `dentalLabWorkspaceRole.test.ts`, clinic/partner role registry tests validate role maps and selected menu/capability decisions. They do not substitute for live browser workflows.
- The partner invitation service defines allowed role lists for diagnostic centers, medical labs, dental labs, supplier managers, academy lecturers and employer recruiters/viewers. This is role-provisioning evidence, not proof that all those employees have passed UI and workflow acceptance.

## 4. Findings and corrective action

| Priority | Finding | Evidence / impact | Required action |
|---|---|---|---|
| P1 | Canonical clinic `RECEPTIONIST` produced no sidebar groups | Resolver recognized `assistant` and `reception`, but not `receptionist` | **Fixed**; the receptionist now receives front-desk navigation plus price-list access, an explicit page allowlist, and browser/unit regression coverage. Exact-head CI remains required. |
| P1 | Role browser coverage is 24 sample identities, not the full registry | 8 canonical clinic roles and 28 diagnostic/lab scoped roles exist; many specialist profiles are not seeded in E2E | Continue adding isolated identities for every specialist role and expand privacy, direct-route, mutation and mobile acceptance. The current sample is not full role certification. |
| P1 | Academy owner workspace is only partially operational | Courses, students and team are connected; content, assessments, certificates, schedule and finance are not fully connected | Implement each real workflow or remove/disable the advertised entry until it is ready. |
| P1 | Candidate/job-seeker path is not a first-class tested identity | `job_seeker` is presentation-level rather than a provisioned backend role in this snapshot | Define canonical candidate identity and test vacancy → application → interview → offer → consent/signature/hire. |
| P2 | Clinic cashier/accountant/receptionist and most specialist employees lack separate browser journeys | Cashier, accountant and receptionist now have dedicated role-design profiles; cashier and receptionist also have dedicated Visual Agent journeys. Specialist employee roles remain incomplete. | **Clinic-role sample coverage added.** Continue specialist identities, direct-route denial, mutation, data-scope and mobile acceptance; do not classify all roles as certified. |
| P2 | Diagnostic/medical/dental specialist roles are mostly represented by owners and one technician/operator | Unit tests cover portions of navigation, but most specialist roles have no browser run | Add full role-specific screens, direct URL denial, data-scope and mutation tests. |
| P2 | Several Master Spec organization types are target-level only | `MEDICAL_ORGANIZATION`, `MANUFACTURER`, `EDUCATION_CENTER`, `PROFESSIONAL_GROUP` are specified, but are not currently first-class cases in IAM context resolution and workspace-home routing | Keep explicitly marked planned/unsupported until an organization context, role, route and workflow are implemented. |
| P2 | Generic `PARTNER` still resolves to marketplace `/shop` | It does not create a vertical-specific operating environment | Do not count it as a substitute for a supplier, manufacturer, academy or other first-class business cabinet. |

## 5. Role/menu unit-coverage expansion

In addition to the receptionist regression, this audit adds a data-driven unit matrix that asserts a non-empty contextual navigation surface for:
- all 8 clinic roles;
- all 9 diagnostic-center roles;
- all 9 medical-laboratory roles;
- all 10 dental-laboratory roles;
- supplier owner/manager/seller;
- lecturer and academy owner;
- employer owner/recruiter/viewer.

These tests validate that each registered role has a navigation route. They do not claim complete page authorization, visual design or end-to-end business workflow coverage.

## 6. Evidence and release boundary

The source-level coverage correction now present on PR #353 includes scope-aware workspace selection, scoped receptionist permissions/menu and separate seeded receptionist/cashier browser profiles. The current candidate head before this audit refresh is `fadf7d0dce118ddbb2470db185dd6b6484dbc9d7`; its CI, Quality Gate and RB-034 runs must be checked on the exact SHA. Vercel still reports a build-rate-limit failure, which is an infrastructure limit and not a successful preview. No older green SHA substitutes for final exact-head evidence.

Visual coverage remains a sample of the role inventory, not proof of every specialist workflow. Academy-owner missing workflows and the unprovisioned job-seeker identity remain explicit release gaps.

**Release status: NOT READY / ROLE CABINET ACCEPTANCE PARTIAL.** No production or staging database was modified by this audit.

## Additional context-selection hardening — 2026-11-30

A follow-up review of the authenticated workspace selector found that the client fallback resolver used the first matching legacy `scopeId` or canonical `organizationId`. That could misidentify the active cabinet when legacy scope IDs were reused, when multiple workspace contexts existed for one organization, or when a stale scope claim was paired with a different organization claim.

**Correction on PR #353:** `selectWorkspaceContext` now treats a supplied scope ID and organization ID as one identity pair. It returns a context only when that pair uniquely matches; an organization-only match or legacy-scope match must also be unique. A stale/mismatched pair and ambiguous match fail closed instead of selecting the first membership. A unique legacy scope without a canonical organization ID remains a compatibility fallback.

Regression tests cover duplicate scope IDs disambiguated by organization, stale scope / organization mismatch, ambiguous organization-only matching and duplicate legacy scope matching. Exact-head CI, browser UX, mobile, role/context, Visual Agent and Preview verification remain required after this commit. This source correction does not certify every specialized role workflow or close the release blockers above.

## 7. 2026-11-30 follow-up — role-specific clinic permissions and browser coverage

The clinic front-desk role was completed as a distinct scoped identity rather than aliasing it to the assistant or global user role:

- `RECEPTIONIST` is seeded as an organization-scoped `PersonRole` for the E2E user; the legacy login role remains only a compatibility identity.
- The receptionist page allowlist contains schedule, reminders, patients, visits, price list and public ecosystem surfaces. It excludes clinical charting, treatment plans, clinic settings, staff, inventory, finance, cashier and clinic subscription management.
- `billing.write` is an action capability, not a navigation grant. It no longer expands to Finance, Cashier or clinic SaaS subscription pages; `billing.manage` remains the elevated page-grant for those management surfaces.
- The receptionist's workspace menu now includes the price list while retaining the front-desk-only scope.
- Browser role-design profiles now contain 24 identities. Visual Agent profiles now also contain 24 identities, with dedicated cashier and receptionist journeys.

These are source and automated-coverage improvements, not full operational acceptance. Supplier manager/seller, academy owner, job seeker, and the specialist diagnostic/medical-lab/dental-lab role families still require independent seeded identities, live scoped switching, allowed/denied route checks, mutations, branch/data-isolation checks and desktop/tablet/mobile evidence.

The previous exact-head npm suite exposed one stale receptionist menu expectation (the new price-list item was absent from the expected array); that expectation has been updated. The resulting latest-head CI must complete before this follow-up can be marked green.
