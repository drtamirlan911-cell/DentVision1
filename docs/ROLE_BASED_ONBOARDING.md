# Role-based onboarding

## Purpose

The onboarding layer introduces users to the active DentVision workspace without replacing organization creation, authentication, IAM, workspace switching, or existing business forms.

Scenario selection reads the active workspace context and effective role. Checklist visibility is intersected with the existing IAM permission resolver and the page grants returned by \`/api/auth/me\`. Onboarding does not grant access and is not an authorization boundary.

## Scenario coverage

The scenario resolver has dedicated paths for the following contexts and role families discovered in the current IAM registries and frontend workspace model:

- Clinic: OWNER, DIRECTOR, ADMIN, MANAGER, DOCTOR, ASSISTANT, RECEPTION / RECEPTIONIST, CASHIER, ACCOUNTANT, legacy LAB, and intern.
- Diagnostic center: DIAGNOSTIC_OWNER, DIAGNOSTIC_ADMIN, DIAGNOSTIC_MANAGER, DIAGNOSTIC_OPERATOR, RADIOLOGIST / diagnostic radiologist, RADIOLOGY_TECHNICIAN, DIAGNOSTIC_RECEPTION, DIAGNOSTIC_FINANCE, DIAGNOSTIC_QUALITY.
- Medical laboratory: MEDICAL_LAB_OWNER, MEDICAL_LAB_ADMIN, MEDICAL_LAB_MANAGER, MEDICAL_LAB_RECEPTION, MEDICAL_LAB_TECHNICIAN, MEDICAL_LAB_VALIDATOR, MEDICAL_LAB_DOCTOR, MEDICAL_LAB_FINANCE, MEDICAL_LAB_QUALITY.
- Dental laboratory: DENTAL_LAB_OWNER, DENTAL_LAB_ADMIN, DENTAL_LAB_MANAGER, LAB_COORDINATOR, DENTAL_TECHNICIAN, CAD_DESIGNER, CERAMIST, ORTHODONTIC_TECHNICIAN, QC_SPECIALIST, LAB_FINANCE.
- Supplier: supplier owner, manager, seller, and legacy seller/supplier aliases.
- Employer: employer owner, recruiter, and viewer.
- Education: academy owner and lecturer.
- Personal contexts: patient, student, buyer, job seeker, user, and verified user.
- Platform contexts: PLATFORM_OWNER, SUPERADMIN, SUPPORT, and developer.

PLATFORM_OWNER and SUPERADMIN have separate scenarios. SUPPORT has its own limited support workflow. The onboarding does not introduce a generic organization role or a new permission catalog. A generic \`PARTNER\` organization type exists in the workspace model, but no separate canonical general-partner role family was found in the role registry; diagnostic centers, laboratories, and suppliers use their actual specialized role families instead.

For ambiguous legacy laboratory technician aliases that do not identify medical versus dental laboratory, the resolver keeps a neutral laboratory route rather than guessing the organization type.

## Experience

1. Welcome introduction: role-specific value proposition and an explicit skip action.
2. Three-step setup guide: short route into the existing configuration sections; the original business forms remain authoritative.
3. Contextual workspace tour: steps render only when their exact \`data-onboarding\` target exists and is visible.
4. Persistent checklist: task links are filtered by effective permissions and accessible page IDs. Users can mark tasks complete, resume setup, and replay the tour.
5. Patient portal tour: uses patient-portal selectors rather than organization-shell selectors.

The introduction is non-blocking: the backdrop does not intercept workspace interaction. Direct navigation away from the page where the introduction/setup panel began closes the panel and preserves the current step.

Tours are role-family specific rather than a single generic shell walkthrough: clinical clinic roles, cashier/accounting roles, diagnostic-center operators/clinicians, medical-lab staff, dental-lab production staff, supplier teams, employers, and academy administrators each receive distinct steps. The patient portal uses its own navigation and content anchors.

## Business process guide

The onboarding now includes an interactive business-process guide, available from the welcome screen and the persistent checklist. It is a learning layer; it does not perform business actions, change permissions, or mark an operation as completed in the underlying business system.

Each route explains:
- the business outcome and the end-to-end operating sequence;
- the person/role responsible for each stage;
- the operational checkpoint that must be true before the next stage;
- common failure modes and statuses that must not be treated as equivalent;
- links only to checklist tasks already visible in the active IAM context.

The process catalog is role-specific rather than one universal workflow. It covers clinic owners/managers, doctors, receptionists, assistants, cashiers/accountants and clinic-lab coordinators; diagnostic-center owners, operators, clinicians and finance; medical-lab owners, reception, technicians and finance; dental-lab owners, production staff and QC; supplier owners and sellers; employers; academy owners; patients, students, buyers and job seekers; support, PLATFORM_OWNER and SUPERADMIN.

The guide deliberately teaches real process boundaries found in the workspace implementation:
- Clinic: appointment, actual visit, clinical record, payment confirmation and follow-up are different stages.
- Diagnostics: SENT, ACCEPTED, IN_PROGRESS, COMPLETED, REVIEWED and DELIVERED are not interchangeable.
- Medical lab: direct intake does not itself authorize a test; prescription policy, specimen traceability, QC and validator release remain separate checks.
- Dental lab: technical assignment, try-in/correction, QC, remake, ready status and proof of delivery are distinct.
- Supplier: order/payment, packing, shipment, proof of delivery, return/dispute response and payout are distinct.
- Employer: organization verification, vacancy publication, application stages, interview response and job offer are distinct; an accepted offer is not an employment contract.
- Academy: draft requirements, course publication, enrollment, access suspension, archive behavior and protected learning history are explained.

A user can mark a route as learned. These acknowledgements are stored as allowlisted `guide.*` progress IDs in the same server-verified user/workspace/role/branch context. They are not evidence that the underlying business operation has been performed. The server rejects arbitrary IDs.

## Contextual workflow guidance inside workspaces

The standalone business guide is complemented by compact, expandable guidance at the exact points where operators make high-impact transitions. These cards are deliberately collapsed by default and do not block the workspace.

Current placements:
- Diagnostic centre referral queue: sent → accepted → study → signed report → reviewed → delivered.
- Medical laboratory direct intake: enquiry → test-policy and prescription check → customer contact/preparation → order conversion.
- Medical laboratory order queue: specimen receipt → processing/QC → independent validator → result release.
- Dental laboratory production board: complete technical brief → production/try-in/correction → QC/remake → dispatch/proof of delivery.
- Supplier sales, returns and delivery: stock/payment/fulfilment; claim response vs. financial refund; delivery zones vs. actual shipment and handover.
- Employer candidate pipeline: organisation verification → vacancy → application → interview response → offer → separate employment contract.
- Academy course list: draft requirements → publication → enrolment/access → archive while preserving learner history.
- Clinic cashier/accounting workspace: service and price → payment type → QR provider confirmation → reconciliation; accountant-specific receipt/debt/expense/period-close guidance.

The card content is available in Russian, English and Kazakh under `onboarding.coach`. It explains the process only; opening or reading the card never performs an action, changes a business status or grants permissions. Each card uses the same responsive surface, reduced-motion handling, keyboard-accessible expand/collapse control and a warning that calls out the most important status boundary.

Checklist state is deliberately split:
- A manual mark is stored as a user confirmation only.
- A small fixed set of actions can create an automatic progress marker after the corresponding workspace API operation returns success (for example: a verified lab result, accepted delivery proof, a published course or vacancy, or a paid receipt).
- Automatic markers are restricted by a fixed client and server allowlist and are bound to the originating user/workspace/role/branch identity. Late responses from a previous workspace are ignored.
- These markers are UX progress signals. They do not grant permissions and do not replace a separate audit of the underlying business record or its downstream state.

## Additional tests

- `src/lib/roleBusinessProcesses.test.ts`: role-specific process coverage, including clinic role splits, medical/dental lab distinctions, seller-vs-owner guidance, and operational pitfalls.
- `src/components/onboarding/RoleOnboarding.test.tsx`: opens the business guide from welcome and checks that learned progress is persisted.
- `src/components/onboarding/WorkflowCoachCard.test.tsx`: checks that contextual guidance stays compact until requested, expands/collapses accessibly and does not imply that reading performs an operation.
- `src/components/onboarding/useRoleOnboardingTaskProgress.test.tsx` and `src/lib/roleOnboardingVerification.test.ts`: separate user confirmation from successful operation responses and reject verification events from another workspace context.
- `dentvision-backend/src/modules/onboarding/onboarding.routes.test.ts`: verified progress IDs are accepted only for the fixed server-side allowlist.
- `src/lib/workflowCoachLocalization.test.ts`: checks that every live workflow-coach string exists in RU/EN/KZ.
- `dentvision-backend/src/modules/onboarding/onboarding.routes.test.ts`: guide process IDs are accepted only through the fixed server allowlist.
- `e2e/tests/role-onboarding.spec.ts`: opening the guide, learning a clinic process, returning to the unfinished setup and resuming it is part of the responsive E2E journey.

## Persistence and privacy

The backend exposes authenticated \`GET /api/onboarding/progress\` and \`PATCH /api/onboarding/progress\` routes.

The server derives identity from the authenticated request:
- user ID from the verified session;
- active organization / legacy workspace scope;
- active role resolved from the existing organization-scoped PersonRole graph where applicable.

Rows are unique by user and onboarding context key. Organization and role are part of that key; branch-scoped workspaces include the verified active branch in the key as well. Existing non-branch keys remain stable, while each branch receives separate progress. Organization, branch and role are stored with the progress record. Checklist updates merge monotonically in a serializable transaction and retry known serialization/unique conflicts.

Only state-machine fields and a fixed allowlist of task identifiers are accepted. Task identifiers are not free-form text. No patient name, IIN, medical history, diagnosis, appointment details, or other PHI is part of the onboarding payload or analytics. The backend has no onboarding analytics event that carries business or clinical data.

## Tour anchors

Organization shell:
- \`workspace-switcher\` — active workspace and context switcher.
- \`workspace-navigation\` — existing navigation, already filtered by IAM.
- \`workspace-main\` — current main work area.
- \`workspace-context\` — existing context / AI panel control.

Patient portal:
- \`patient-overview\`
- \`patient-navigation\`
- \`patient-content\`

Missing or off-screen anchors are omitted; the resolver never fabricates a selector.

## Tests

- \`src/lib/roleOnboarding.test.ts\`: role-family resolution, separate platform roles, specialized diagnostic/lab/partner paths, legacy clinic permission aliases, page-grant filtering, safe handling of ambiguous lab roles, and real-anchor filtering.
- \`src/components/onboarding/RoleOnboarding.test.tsx\`: welcome rendering and skip behavior.
- \`dentvision-backend/src/modules/onboarding/onboarding.routes.test.ts\`: user/org/role context-key isolation, platform-owner/SUPERADMIN separation, deduplication and allowlist filtering.

When adding a checklist task, update the frontend scenario and the backend \`ONBOARDING_STEP_IDS\` allowlist together. A task that is not in the backend allowlist cannot be persisted.

## Acceptance still required

Run frontend tests, lint and typecheck; backend tests/build; migration validation against the isolated E2E database; and Playwright at phone, tablet, desktop and wide viewports in both themes. Inspect rendered screenshots and test navigation, permission-denied states, browser back/forward, network interruption and progress restoration on the exact commit. Do not mark visual, integration, E2E or release acceptance complete based on source review alone.


## Role-family tour anchors

The current route supplies the tour target. The resolver checks that a target exists and is visible before showing a step.

| Workspace | Tour anchors |
|---|---|
| Clinic | `clinic-schedule`, `clinic-schedule-navigation`, `clinic-schedule-controls`, `clinic-patient-directory` |
| Clinic finance | `clinic-cashier`, `clinic-cashier-navigation`, `clinic-cashier-ledger` |
| Diagnostic center | `diagnostic-workspace`, `diagnostic-navigation`, `diagnostic-operations` |
| Medical laboratory | `medical-lab-workspace`, `medical-lab-direct-intakes`, `medical-lab-orders` |
| Dental laboratory | `dental-lab-workspace`, `dental-lab-production-navigation`, `dental-lab-production` |
| Supplier | `supplier-workspace`, `supplier-catalog`, `supplier-sales` |
| Employer | `employer-workspace`, `employer-vacancies`, `employer-candidate-pipeline` |
| Academy | `academy-workspace`, `academy-courses-and-learners` |
| Patient | `patient-overview`, `patient-navigation`, `patient-content` |

The family tours retain only the common workspace switcher and navigation steps. Domain-specific steps are omitted when the user is on a route where the relevant domain panel is not mounted.
