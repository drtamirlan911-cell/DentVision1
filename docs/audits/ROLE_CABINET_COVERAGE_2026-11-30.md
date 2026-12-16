## 2026-12-11 visual follow-up — diagnostic workspace heading duplication

- Visual Agent artifact `diagnostic-owner/desktop-1440/01__diagnostics_center_tab_worklist.png` shows the organization context in the global workspace switcher, then repeats “Диагностический центр” in both the DiagnosticsLayout sub-header and the page-level heading. The center/laboratory layout had no secondary navigation in that sub-header, so it consumed vertical space without adding a distinct navigation action.
- The candidate now suppresses that redundant DiagnosticsLayout header only for diagnostic-center and laboratory contexts; the page-level heading and global organization/workspace context remain. Generic clinic diagnostics retains its compact section header/navigation.
- The same exact-head review found a backend TypeScript error: `iam.routes.ts` called `shouldAttachMemberPartnerBranchHint` without importing the existing exported helper from `contexts.ts`. The import is corrected without changing the branch-scope policy.
- These are source corrections grounded in the screenshot and CI log. They are **not yet accepted**: fresh CI, Quality Gate, Vercel Preview and new role-specific visual artifacts must pass on the resulting HEAD. The prior PNG is pre-fix evidence and must not be represented as post-fix acceptance evidence.

---

## 2026-12-02 follow-up — hide unused diagnostic discovery from clinic finance roles

- Extended the nested diagnostics policy: clinic-only catalog discovery (`centers` / `laboratories`) requires `diagnostics.read`; the diagnostic registration action requires `diagnostics.write`; clinic settings require `settings.manage`.
- Added these assertions to the cashier regression, so generic patient/billing permissions no longer reveal the diagnostic work queue or center/laboratory discovery actions.

---

## 2026-12-02 follow-up — remove duplicate responsive role-gate runs

- The exhaustive role/context suite enumerates 49 role identities across eight Playwright projects, while the full route × role authorization audit itself executes only in `role-1280`; other projects perform responsive route sampling and screenshots.
- The role acceptance matrix is being constrained to three canonical geometry profiles: desktop 1280, tablet 820 and mobile 390. The dedicated Visual Agent still covers all roles across desktop/tablet/mobile, and Mobile Design still owns the additional widths and WebKit/iPhone coverage. No role identity, primary/forbidden action assertion, tenant isolation check or route authorization assertion is removed.
- This is a CI de-duplication, not a relaxation of the authorization model. Exact-head CI must verify the new test selection before it is accepted.

---

## 2026-12-02 follow-up — permission-aware nested diagnostics navigation

- Source review found a second navigation layer in `DiagnosticsLayout`. Its previous filter used organization type and the broad `diagnostics` page grant, so finance-only diagnostic-center and laboratory roles could see clinical work links such as Results and Calendar.
- The clinic-specific Diagnostics Settings screen was also visible inside partner workspaces even though it reads and writes `Clinic.settings`.
- The candidate adds a shared visibility policy based on active organization scope and current IAM permissions. Clinical/referral work requires the relevant diagnostics/lab read capability; statistics require `analytics.read`; partner settlements require `billing.read`; Clinic diagnostic settings require Clinic context plus `settings.manage`. Partner contexts no longer see clinic-only discovery, registration or settings links.
- Eight focused unit scenarios cover diagnostic-center finance, medical-lab finance, diagnostic operator, medical-lab operator, clinic finance-only, clinic manager and superadmin registration visibility.
- **Authorization boundary unchanged:** this helper controls navigation only. Backend permission, tenant and branch enforcement remains authoritative. RB-035 stays OPEN pending the full route × role × tenant × organization × clinic × branch × session negative matrix.
- Prepared on top of `6bd04873931a41fd488f9a48a60d2b25bd2d7b82`; it remains detached until that parent's exact-head E2E run finishes.

---

## 2026-12-02 follow-up — mobile return to the active workspace

- Source review found that `EcosystemContextCard` navigated correctly to the active workspace home but did not notify the containing mobile sidebar to close. The user arrived at the right route while the drawer remained open over the work surface.
- The shared card now exposes an optional post-action callback. `EcosystemSidebar` wires it to the existing mobile drawer toggle only in compact mode; desktop navigation is unchanged. The callback also covers the no-active-context action that opens the workspace selector, so the selector is not stacked over an open drawer.
- The focused component test verifies the callback after returning to the supplier cabinet. The specialist mobile gate now starts from a different section (`/profile`), opens the actual drawer, uses the real `Открыть рабочий кабинет` shortcut, checks the exact role-specific home URL including query parameters, and verifies that the drawer is closed.
- **Scope:** this closes a mobile navigation handoff defect and adds role-driven regression coverage. It is not a complete workspace switch / tenant / branch / session authorization certification. RB-035 remains OPEN and overall release acceptance remains PARTIAL until all exact-head gates and the broader matrix are evidenced.

---

## 2026-12-02 follow-up — responsive specialist cabinet navigation acceptance (PR #353)

- Source change: `c755fb2d1a754820a91c0640178a00810fd55b04` on `integrate/jarvis-product-knowledge-20261125`.
- The 22 diagnostic-center, medical-laboratory and dental-laboratory specialist role menu checks previously ran only in the desktop `role-1280` project. The same primary-work and forbidden-action assertions now run in three explicit browser contexts: desktop `role-1280`, narrow tablet `role-tablet-820`, and compact mobile `role-mobile`.
- The mobile case opens the actual `Открыть меню` control and verifies the navigation drawer is open, has `data-mobile-open=true`, and is exposed as a dialog before role-specific menu assertions. This avoids treating a translated-offscreen drawer as visible mobile navigation.
- Evidence filenames now include the Playwright project so desktop/tablet/mobile artifacts do not overwrite one another.
- **Scope:** this improves role-specific navigation and responsive drawer acceptance. It does not certify every specialist endpoint, mutation, tenant/branch/session combination, complete domain lifecycle, or physical-device behavior. RB-035 remains OPEN; role cabinet acceptance remains PARTIAL until the exact-head CI/E2E gates and the full authorization matrix are evidenced.
- Exact-head CI, Quality Gate, RB-034 and Vercel Preview must be rechecked after this source commit. No main merge or staging/production operation was performed.

---

## 2026-12-02 follow-up — deterministic Clinic A CRM visual evidence

- Review of `visual-evidence-mobile` showed the mobile gate logged in as `owner-a@test.com` but did not explicitly select the seeded Clinic A workspace. Its screenshot could therefore reflect another available clinic membership with zero seeded patients, even while the switcher correctly displayed a clinic-owner role.
- The mobile login helper now selects the exact `E2E Clinic A` scope via the real workspace switcher and asserts it is active. Before saving screenshots it requires the seeded `Иван Петров` patient card and matching appointment to render on the Patients and Schedule routes.
- `seed-e2e.ts` already assigns the patient to the active default branch; the appointment upsert previously omitted `branchId`. Both create and update paths now assign the same branch, matching the appointment API's selected-branch query filter.
- This closes a visual-fixture determinism gap, not the complete RB-035 permission/data-isolation matrix. All roles, unauthorized routes, mutations, branch/session combinations and complete domain lifecycles still require independent evidence.
- Previous parent `01aa386` passed core E2E, browser UX, mobile layout gate, Quality Gate and RB-034; role/context gate had not finished when this follow-up was authored. Re-run exact-head checks after this change.

**Cabinet evidence quality improved; role and release acceptance remain PARTIAL.**

---

## 2026-12-02 source follow-up — full canonical role identity parity

- Reviewed PR #353 parent `55d2797e2196b73bf3e5972494cb9caa20f1d3c3`; the branch is still OPEN / not merged and the main baseline remains `88ac207cefad1ba42e3b272b3e4a868662eb91bb`.
- Confirmed 49 distinct identities in `role-design-gate.spec.ts` (27 base + 22 specialist) and 49 in `visual-agent.spec.ts`; Visual Agent runs desktop, tablet and mobile journeys.
- Confirmed the canonical registries still contain 8 clinic and 28 diagnostic/medical-lab/dental-lab roles. Added a regression test that parses those registries and checks all 36 keys have a role-design and Visual Agent identity; it explicitly maps MEDICAL_LAB_TECHNICIAN to medical-lab-tech.
- The test is a coverage-integrity guard, not a replacement for RB-035. Direct route/action/tenant/clinic/branch/session authorization and full domain mutation/lifecycle acceptance remain open.
- On the reviewed parent: CI run 6624 CANCELLED; Quality Gate 11259 SUCCESS; RB-034 1650 SUCCESS; Vercel commit status SUCCESS. A new commit requires all exact-head checks again.

**Role cabinet acceptance remains PARTIAL; release remains NOT READY.**

---

# DentVision — Role & Cabinet Coverage Audit

## 2026-12-10 correction — receptionist clinical boundary

This correction supersedes older statements in this audit that listed `visits` as an allowed Receptionist page or browser journey. The canonical server allowlist in `dentvision-backend/src/lib/permissions.ts` grants `RECEPTIONIST` the front-desk pages `schedule`, `reminders`, `patients`, `pricelist` and `diagnostics-referrals`; it does **not** grant `visits`, `medical-card`, `dental-chart`, `treatment-plans` or other clinical-record pages. This matches Master Spec §7.3 and `docs/DENTVISION_CLINIC_ROLE_MATRIX.md`: reception handles patient flow and registration, not clinical record authoring or unrestricted clinical data.

The navigation unit tests already enforce this boundary. The role-design and Visual Agent fixtures had drifted by including `visits`, which caused the Visual Agent to open a forbidden route and then incorrectly expect `/crm/visits` to remain active after IAM correctly redirected to `/crm/schedule`. The fixtures have been reconciled to the server allowlist; the exhaustive role-design route matrix continues to test the direct `/crm/visits` denial. The Visual Agent readiness helper now evaluates the page's `main` content rather than sidebar text, so a populated shell cannot mask a blank/loading viewport. This is a test/documentation correction, **not** a permission expansion or reduction in the production backend.

## 2026-12-10 supplier tab routing — screenshot-confirmed defect and source correction

Visual Agent artifact `48378109725` contains 1,024 PNG screenshots across 49 role identities and three viewports. The supplier-owner desktop screenshots `supplier-owner/desktop-1440/01__supplier_tab_team.png` and `01__supplier_tab_finance.png` show the matching sidebar destination selected while the main content remains the supplier overview. The paired text snapshots confirm the same mismatch. This is a confirmed URL-to-view synchronization defect, not merely an empty-data state.

`SupplierWorkspace.tsx` maintained both local React tab state and the URL query parameter. The supplier tab resolver has been extracted to `src/lib/supplierWorkspaceNavigation.ts`; the rendered tab is now derived from the URL and the active supplier role, while tab actions update the URL. Owner-only Team and owner/manager Finance boundaries remain explicit. `src/lib/supplierWorkspaceNavigation.test.ts` covers allowed base tabs, owner/manager restrictions, role casing and invalid deep links.

The Visual Agent readiness helper was also corrected to wait for meaningful content in `main` rather than counting sidebar text. The compact supplier workspace no longer renders a second horizontal route-tab bar: the role-aware workspace drawer is the single route-navigation surface on tablet/mobile, while page-local controls remain for filters and task actions. Visual Agent now asserts that supplier route buttons are not duplicated in the compact page content. The supplier screenshots above are historical evidence from the pre-fix SHA; they are not acceptance evidence for the correction. Fresh exact-HEAD CI, role-design, Visual Agent screenshots and Preview verification are still required.

---1 — Full Role & Cabinet Coverage Audit

**Audit date:** 2026-12-02 (source follow-up)  
**Repository:** `drtamirlan911-cell/DentVision1`  
**Integration branch:** `integrate/jarvis-product-knowledge-20261125`  
**Audit baseline:** `55d2797e2196b73bf3e5972494cb9caa20f1d3c3` (reviewed parent before parity-gate commit)  
**Source correction:** `e1eb9df2e1779def79378051912b05775664a5d4`  
**Normative sources:** `docs/DENTVISION_MASTER_SPEC.md` v5.0 and `docs/PRODUCT/CABINET_UX_AND_WORKFLOW_STANDARD.md`

## 1. Executive result

The source contains substantially more roles than the current browser role fixture covers. A complete inventory finds:

- **8 canonical clinic roles** in `CLINIC_ROLE_DEFINITIONS`;
- **28 specialized diagnostic / medical-lab / dental-lab roles** in `PARTNER_ROLE_DEFINITIONS`;
- additional supplier, academy, lecturer, employer, patient, student and platform identities;
- **11 legacy/global `UserRole` enum values**, with aliases and organization-scoped roles layered on top.

The current source candidate has an expanded browser identity matrix: role-design declares 27 base profiles plus 22 specialist partner profiles (49 unique identities), and Visual Agent represents the same 49 identities at desktop, tablet and mobile. Together the role matrices cover all 8 canonical clinic roles and all 28 canonical diagnostic / medical-lab / dental-lab roles, plus patient/student, lecturer, academy owner, supplier, employer and platform identities. MEDICAL_LAB_TECHNICIAN has an explicit mapping to the medical-lab-tech test profile. A new parity regression reads the canonical role registries and asserts every one of the 36 clinic/partner role keys has a matching role-design and Visual Agent profile. This closes the earlier missing-profile enumeration gap, but not full authorization, workflow or release certification.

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
| `diagnostic_finance` | Settlements / finance | Finance and analytics only; no clinical queue or patient-linked cashier context | Unit navigation coverage; no dedicated browser profile |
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
| `dental_lab_manager` | Branch production manager | Branch-scoped production, QC, team/assignments and shipping; finance, service pricing and organization-wide materials require separate explicit access | Unit navigation / capability coverage; no browser profile |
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

The `SupplierWorkspace` has URL-backed tabs for orders, stock, returns, ads, analytics, catalog, profile, finance and team. The route validates the requested tab after the role is loaded; finance is limited to owner/manager, team to owner, and write capability to owner/manager. The browser and Visual Agent matrices now seed and separately exercise owner, manager and seller identities through the real `SUPPLIER` context switch. This is sampled UI/route evidence only: full mutation, data-isolation, payout, returns, permission-denial and responsive acceptance for every supplier action remains pending exact-head E2E.

### 2.6 Academy / lecturer / student

- `academy_owner`: first-class organization context derived from academy ownership; owns course, learner and team administration.
- `lecturer`: separate `LECTURER` workspace; invitation-based academy membership and its own courses, analytics, finance and profile tabs.
- `STUDENT`: global learning identity; personal `/school` surface and course entitlements.

Lecturer and academy owner are separate profiles in both browser matrices. Lecturer selects the `LECTURER` switcher context; the academy owner selects the `ACADEMY` context and uses a dedicated, minimally privileged `academy_owner` assignment. The owner page exposes three tabs — **courses, students and team** — plus a real module/lesson editor from each course card. Editing is enabled only before learner history exists; courses with enrollments, assessment attempts or certificates are read-only because lesson-ID replacement would destroy progress references. Versioned course revisions are not yet implemented. Assessments, certificates, schedule and finance remain partial and are not treated as complete merely because their names appear in navigation. Student has its own role fixture and Visual Agent journey.

### 2.7 Employer / candidate

- `employer_owner`: owner / hiring controls;
- `employer_recruiter`: candidate pipeline and assigned-vacancy work;
- `employer_viewer`: read-only vacancy / hiring monitoring.

The employer route has role-specific guidance and publication checks. All three employer roles have separate role-design and Visual Agent profiles that exercise explicit organization switching and owner/recruiter/viewer routes. `career-lifecycle.spec.ts` separately exercises one candidate-origin hiring lifecycle. These are complementary samples, not full role-by-role authorization of every vacancy, pipeline, finance and legal-signature action.

`CareerWorkspace` exists with overview, applications, invitations, interviews, offers and resume views. The candidate-origin lifecycle E2E registers its candidate as `STUDENT` and verifies resume → invitation → application → interview → offer. The role-design gate and Visual Agent now sample `/career` and its URL-backed tabs under that same Student identity. `job_seeker` remains a presentation-level alias, not a value in the backend `UserRole` enum or a seeded canonical organization-scoped role. The personal candidate flow is therefore browser/API-covered, but a separate job-seeker IAM identity and independent role/permission contract remain **not yet implemented/proven**.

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

At reviewed source parent 55d2797, the gate declares **49 unique role identities** in two arrays: 27 general / base profiles plus 22 specialist partner profiles. The specialist array contains seven diagnostic-center, seven medical-laboratory and eight dental-laboratory employees. The combined arrays cover the full canonical registry: all 8 clinic roles and all 28 diagnostic / medical-lab / dental-lab roles.

The gate performs role-aware sign-in, active workspace selection, expected-entry and role-label assertions, route discovery, screen/security checks and responsive sampling. The 22 specialist profiles receive a dedicated workspace acceptance journey for primary/forbidden navigation and selected denied deep-link normalization. That specialist acceptance journey is intentionally desktop-only; its existence does not prove every specialist mutation or branch-level workflow.

A new parity test reads `clinicRoleAccessRegistry.ts` and `roleAccessRegistry.ts`, checks the expected 8 + 28 canonical counts, and maps every canonical key to a role-design identity. The one deliberate alias is `MEDICAL_LAB_TECHNICIAN` → `medical-lab-tech`. It also checks that the same canonical roles exist in Visual Agent. This keeps the browser fixture synchronized with future registry changes.

### 3.2 Visual Agent

`e2e/tests/visual-agent.spec.ts` now declares the same **49 role identities**. It executes each identity's declared journeys at desktop, tablet and mobile viewports and records screenshots plus runtime checks. Scoped profiles switch to their intended organization context before inspecting the cabinet. The Visual Agent covers responsive rendering and selected task journeys; it is not proof of every screen, API mutation, access-control combination or live-created organization lifecycle.

### 3.3 Business and organization-owner journeys

- `business-owner-journeys.spec.ts` covers new-account/partner onboarding, clinic staff flows and creation of supported organization types. Creation success does not test every invited role's own cabinet.
- `organization-owner-lifecycle.spec.ts` covers owner creation, staff lifecycle, invitations, branch management and clinic archive behavior. It is not an employee-role matrix for each vertical.
- `workspaceNavigation.test.ts`, `dentalLabWorkspaceRole.test.ts`, clinic/partner role registry tests validate role maps and selected menu/capability decisions. They do not substitute for live browser workflows.
- The partner invitation service defines allowed role lists for diagnostic centers, medical labs, dental labs, supplier managers, academy lecturers and employer recruiters/viewers. This is role-provisioning evidence, not proof that all those employees have passed UI and workflow acceptance.

## 4. Findings and corrective action

| Priority | Finding | Evidence / impact | Required action |
|---|---|---|---|
| P1 | Canonical clinic `RECEPTIONIST` produced no sidebar groups | Resolver recognized `assistant` and `reception`, but not `receptionist` | **Fixed**; the receptionist now receives front-desk navigation plus price-list access, an explicit page allowlist, and browser/unit regression coverage. Exact-head CI remains required. |
| P1 | Browser identity inventory covers the 36 canonical clinic/partner roles, but complete authorization certification is still open | 49 role identities now map to all 8 clinic and 28 diagnostic/lab registry roles; selected browser journeys do not cover every route, mutation, branch/session combination or lifecycle | Keep RB-035 open until the route × role × tenant × organization × clinic × branch × session matrix, negative tests and authorized mutation workflows pass on the exact candidate head. |
| P1 | Academy owner workspace is only partially operational | Courses, students, team and pre-enrollment module/lesson editing are connected; content versioning for courses with learner history, assessments, certificates, schedule and finance remain incomplete | Implement versioned course revisions and the remaining owner workflows; keep protected learning history read-only until revisions are supported. |
| P1 | Candidate identity is not yet a distinct canonical IAM role | Personal CareerWorkspace and candidate lifecycle are now sampled under `STUDENT`; `job_seeker` remains presentation-only | Decide whether candidate status should be a first-class scoped identity without conflating it with employer vacancy-management permissions; keep contract/signature/hire acceptance separate. |
| P2 | Clinic cashier/accountant/receptionist and most specialist employees lack separate browser journeys | Cashier, accountant and receptionist now have dedicated role-design profiles; cashier and receptionist also have dedicated Visual Agent journeys. Specialist employee roles remain incomplete. | **Clinic-role sample coverage added.** Continue specialist identities, direct-route denial, mutation, data-scope and mobile acceptance; do not classify all roles as certified. |
| P2 | Diagnostic/medical/dental specialist roles are mostly represented by owners and one technician/operator | Unit tests cover portions of navigation, but most specialist roles have no browser run | Add full role-specific screens, direct URL denial, data-scope and mutation tests. |
| P2 | Several Master Spec organization types are target-level only | `MEDICAL_ORGANIZATION`, `MANUFACTURER`, `EDUCATION_CENTER`, `PROFESSIONAL_GROUP` are specified, but are not currently first-class cases in IAM context resolution and workspace-home routing | Keep explicitly marked planned/unsupported until an organization context, role, route and workflow are implemented. |
| P2 | Generic `PARTNER` still resolves to marketplace `/shop` | It does not create a vertical-specific operating environment | Do not count it as a substitute for a supplier, manufacturer, academy or other first-class business cabinet. |

## 5. Role/menu unit-coverage expansion

A separate E2E parity check now complements the navigation unit matrix: it compares all 8 clinic and 28 partner role definitions directly with the role-design and Visual Agent identity arrays. The identity check prevents a canonical registry role from silently disappearing from browser coverage; it does not elevate the role to release-certified status.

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


## 8. 2026-12-01 follow-up — Academy founder and supplier staff role separation

**Source snapshot before this audit update:** PR #353, branch `integrate/jarvis-product-knowledge-20261125`, head `ca5f251ea267e8a0309ff580453771777007b69d`. This documentation commit advances the branch again; exact-head CI, RB-034 and Preview must be re-read after it.

- **Academy founder onboarding:** universal self-service registration now assigns the dedicated organization-scoped `academy_owner` role and returns the owner to `/academy/workspace`. The legacy Academy registration path and idempotent self-service retry repair generic `owner` / `lecturer` assignments to the founder role. `academy_owner` receives only `academy.read`; actual course, learner and team operations are additionally checked against `Academy.ownerId` and the active Academy organization. It does not receive clinic `OWNER` permissions or platform-wide `academy.manage`.
- **Lecturer separation:** the lecturer remains a `LECTURER` switcher context and a separately seeded identity. Its token's canonical organization type is `ACADEMY`; this is distinct from the UI switcher scope and is asserted separately.
- **Supplier employee separation:** isolated E2E identities now use real `SupplierMember.role` values: owner, manager and seller. Their canonical organization-scoped permission identity remains the narrow seller capability; operational owner/manager/seller visibility is derived from the SupplierMember record. No generic clinic `MANAGER` role is minted for a supplier manager. The browser and Visual Agent matrices cover all three, with negative assertions for owner-only team and finance tabs.
- **Context claim contract:** tests now distinguish switcher scope from JWT organization type. Supplier uses `SUPPLIER` as the switcher scope and `SUPPLIER_COMPANY` as the canonical organization type; Academy lecturer uses `LECTURER` as the switcher scope and `ACADEMY` as the canonical organization type.
- **Career / candidate boundary:** the Career OS lifecycle test covers resume → invitation → application → interview → offer under `STUDENT`; role-design and Visual Agent also sample all six `/career/*` tabs under the Student profile. A regression test asserts STUDENT receives no employer `jobs.read`, `jobs.write` or `jobs.manage`. `job_seeker` remains non-canonical and presentation-only.
- **Academy content authoring:** owners can now edit modules and lessons for courses with no enrollment, assessment or certificate history. The editor switches to read-only once history exists, matching the backend's immutable lesson-history guard. Versioned revisions for existing learners, assessments, certificates, timetable/attendance and finance/payouts remain partial.
- **Current evidence boundary:** on the preceding head `a5be366725008b9a8d4208657bc0e1042a830ab3`, backend lint, frontend lint, unit tests, Quality Gate and RB-034 passed; E2E was cancelled when later commits landed. On `ca5f251`, CI / Quality / RB-034 were running and the Vercel Preview was queued when this source review began. This audit update does not claim successful E2E, a READY Preview or release certification.

**Release status remains NOT READY / ROLE CABINET ACCEPTANCE PARTIAL.**
- **Career browser follow-up:** role-design maps authenticated `/career/*` routes to the personal-profile grant; Visual Agent covers all six CareerWorkspace tabs under the Student identity. Employer vacancy and hiring-pipeline APIs remain behind explicit `jobs.*` permissions; candidate `/api/jobs/me/*` routes are authenticated and scoped to the caller's own records. The Student permission regression test asserts that it receives none of the employer grants. This covers the personal candidate experience, not a separate `job_seeker` role.


## 2026-12-04 follow-up — medical-laboratory role-driven queues

The medical-laboratory workspace now exposes URL-backed operational queues derived from the active membership's server-issued medical-lab capabilities:

- Reception is routed to intake (ordered, sample_collected); technicians default to processing (received, processing) and can switch to intake when their capability set includes collection/receipt. Orders returned after a failed QC decision are also routed back to the processing/rework queue.
- Quality staff receive a QC queue for result_ready orders without a recorded QC decision.
- Validators receive only result_ready orders whose persisted qualityControl.decision is passed and whose QC performer is recorded. The backend still re-checks the validator against the QC performer and result authors before release.
- Laboratory doctors receive the interpretation queue for verified results that do not yet contain a saved interpretation.
- Owners, admins and managers with multiple operational capabilities receive an overview plus only the stage queues supported by their capability set. Finance-only identities receive no operational queue.
- The selected queue is stored in the queue URL parameter. A stale or unauthorized queue deep link falls back to the allowed role default after capability loading; the UI does not add or change API permissions.
- Queue counts and filters use the existing laboratory order list and persisted lifecycle metadata. They do not claim per-employee assignment or SLA ownership, which requires separate backend workflow evidence.

Regression tests cover role-to-queue mapping, default queues, stale/forged queue fallback, status filtering and QC/validation separation. Backend authorization remains authoritative for every read and mutation. **RB-035 and D10 remain OPEN/PARTIAL; this targeted workspace improvement does not certify the complete role × tenant × branch × session matrix or the full LIS lifecycle.**


### 2026-12-04 assigned-work RBAC follow-up — Medical Laboratory

The medical-laboratory workspace now has server-side scope enforcement matching the canonical partner role registry:

- `ORGANIZATION` roles (owner, admin, quality) resolve to the active laboratory tenant; `BRANCH` roles (manager, reception, technician) require a verified active branch from that same laboratory and read only orders whose `laboratoryBranchId` matches it.
- `ASSIGNED` roles (validator, laboratory doctor) can read only orders with their own active or completed work-item assignment; mutation access requires the assignment to remain active.
- New clinic-originated medical-lab orders are associated with the receiving laboratory's active default branch, independently of the originating clinic branch. Existing orders are backfilled to that laboratory default branch where the canonical organization and active branch exist; unresolved legacy rows remain unassigned and are not silently widened to all branches.
- Managers/owners can assign only users holding the exact canonical validator/doctor role in the same organization. Validator assignment is allowed only after passed QC; doctor assignment only after validation and before interpretation. Reassignment/revocation/completion preserve the history row; they do not delete it.
- The verify and interpretation endpoints independently re-check the active assignment even when a user also has a branch-scoped role. The client hides those actions unless the authenticated user owns the corresponding active assignment; server checks remain authoritative.
- Release/E2E workflow explicitly applies the raw assignment migration to its isolated database. Unit/source-contract tests cover scope policy, branch/assigned SQL filters, candidate validation, stage gates, assignment history and the parameterized PostgreSQL predicates.

**Acceptance boundary:** this closes the reviewed source-level medical-lab `ORGANIZATION` / `BRANCH` / `ASSIGNED` scope gap for the listed order routes. It does not close RB-035's full route × role × tenant × organization × clinic × branch × session negative matrix, nor certify the entire LIS/analyzer/PACS integration, clinical sign-off policy, PHI retention/restore, operator acceptance, or DICOM/LIS release readiness. RB-035 remains OPEN and Medical Laboratory remains PARTIAL until the full matrix and remaining release evidence pass.
   
## 2026-12-04 follow-up — independent validation and queue-count parity

- Prevented assignment of a validator who performed the successful QC on the same result. The server applies this rule during preflight and repeats it after locking the order row, so a stale QC update cannot create a self-validation assignment.
- Kept validation queue badges consistent with the visible list by passing the current authenticated user ID to the same queue filter. Self-QC orders are therefore excluded from both the list and its badge count.
- Added source-contract coverage for both server-side self-QC checks and UI coverage ensuring the queue badge and list use the same identity-aware predicate.
- These are targeted safeguards; they do not close the complete RB-035 matrix or certify the full LIS lifecycle.


## 2026-12-04 follow-up — clinical vs finance analytics boundary

- Medical-lab assignment flow now rejects a validator who performed the same order's QC twice: before the assignment transaction and again after the order row is locked. The validation queue badge receives the same authenticated user ID as its displayed order filter, so self-QC exclusions do not cause badge/list drift.
- Diagnostic finance-only roles no longer receive a clinical cashier deep link. `diagnostic_finance` returns to `/diagnostics/center?tab=finance`; the cashier queue requires both diagnostics-read and billing-manage capability because the queue contains patient/referral context.
- Partner statistics use an explicit data mode: center operations require `diagnostics.read/manage`, laboratory operations require `lab.read/manage`, and partner finance statistics require both `billing.read` and `analytics.read` and read only active-scope settlement aggregates.
- Clinic finance roles with `analytics.read` but no `diagnostics.read/manage` no longer see clinical diagnostics statistics. The page does not issue a referral query for them. Server routes for `GET /diagnostics/referrals`, `GET /diagnostics/dashboard`, and direct referral detail require the active clinic diagnostics permission, in addition to the existing org/branch authorization.
- Added frontend statistics-mode matrix tests, navigation allow/deny tests, backend referral/dashboard/detail contract tests and settlement aggregation tests. These targeted fixes do not close the full RB-035 matrix.


## 2026-12-07 follow-up — role-first interface clarity

**Normative basis:** `docs/DENTVISION_MASTER_SPEC.md` v5.0 and `docs/PRODUCT/CABINET_UX_AND_WORKFLOW_STANDARD.md`. This is an implementation audit on the existing #355 integration line, not a release certification.

### Findings and corrections

- The persistent organization selector is owned by the global shell header. The Academy owner empty-context prompt also rendered a second `WorkspaceSwitcher`, contradicting the single-selector contract. Removed the duplicate and made the prompt direct users to the visible global selector.
- The switcher showed organization and scoped role but did not expose the currently selected branch until opened. It now shows the organization name, human-readable workspace type, membership-scoped role and selected branch in the persistent trigger. Medical and dental laboratories are distinguished instead of both being labelled generically.
- Mobile bottom navigation used different abbreviations for the same return action (for example laboratory, lecturer and employer labels). It now consistently says `Кабинет`; the global header carries workspace identity and role.
- The ecosystem context bridge relied on a partial hard-coded role dictionary and exposed a generic “Открыть” action that fell back to AI when there was no patient or case. It now resolves the scoped membership role and workspace type through shared helpers, and the contextual open action appears only when a patient or case exists.
- The Academy managed routes use an explicit server-side `requireAcademyOwner` check against the active organization and academy owner record. The frontend Academy sidebar/home resolver previously showed the team route for every `ACADEMY` membership. It now exposes the owner workspace only for recognized Academy-owner role keys. The sidebar remains bound to the selected organization type even when a role has no permitted home route.
- Supplier, lecturer, dental-lab and medical-lab entry wording was normalized; a guide was added to the Academy owner home and supplier wording distinguishes owners, managers and ordinary supplier employees.

### Regression evidence

- `src/lib/roleCabinetClarity.test.ts` pins the single global selector, active-organization sidebar scope, safe contextual open action, eight role-start entry points, supplier terminology, laboratory wording and Academy owner guidance.
- `src/lib/workspaceNavigation.test.ts` covers workspace-type labels and Academy owner-only route/menu visibility.
- `src/layouts/BottomNav.policy.test.ts` covers one consistent mobile cabinet destination across workspace types.
- `src/components/ecosystem/EcosystemContextCard.test.tsx` covers organization and type wording for diagnostic-centre and medical-laboratory owners.
- The existing role-design and Visual Agent source matrices still enumerate 49 canonical roles. They are profile-coverage evidence, not proof that all 49 live role journeys pass on this SHA.

**Acceptance boundary:** the targeted clarity findings above are corrected in source and regression tests. Exact-head CI, Quality Gate, RB-034, responsive role journeys, Visual Agent screenshots and owner lifecycle gates must pass on the final documentation head before this slice is marked accepted. The current Preview must also be READY for that same SHA before visual inspection is claimed.

**Release remains NOT READY.** RB-035, PHI lifecycle/restore, production browser/network evidence, branch protection, legal/EDS, payments, DICOM/PACS/LIS, Android hardware and full partner/Marketplace/Academy/Community/employer lifecycle acceptance remain OPEN/PARTIAL.


## 2026-12-11 — Role screenshot evidence status

- The Visual Agent archive `visual-evidence-agent-48713289522` contains authenticated role workflows for 49 role identities across desktop 1440, tablet 820 and mobile 390. The paired 147 runtime summaries contain no console, page, failed-request, HTTP or server errors.
- Additional viewport files in the role-design ZIP whose runtime metadata is `skipped` are not role screenshots. The role-gate artifact writer now removes stale/blank PNGs for skipped projects and marks `screenshotCaptured: false`; use the dedicated Visual Agent/Mobile Design artifacts for the corresponding viewport acceptance.
- Do not treat a file's presence alone as evidence of a rendered cabinet: pair images with a passing runtime record and test status.
