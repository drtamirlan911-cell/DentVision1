# DentVision1 — Workspace UI polish and acceptance register

**Status:** Active implementation register  
**Branch / PR:** `audit/commercial-readiness-20261219` / PR #372  
**Purpose:** Track every operational workspace and shared interface layer through a consistent, evidence-based visual and usability pass. This register supplements `DESIGN.md`; it does not introduce a second theme.

## Product contract

One DentVision product language across clinic, diagnostic, laboratory, partner, supplier, finance, owner and super-admin workspaces. The shell, typography, data hierarchy, cards, tables, charts, form controls, statuses, loading states and motion must feel related without erasing role-specific workflows.

Visual work must not change business rules, server-side permissions, tenant/branch scoping, financial calculations, clinical meaning, or route semantics unless a separate functional defect is explicitly proven and tested. A hidden action is never an authorization boundary.

### Visual hierarchy

1. Current workspace, organization and branch context.
2. The user's immediate task and its primary action.
3. Operational state: queue, owner, deadline, status and next step.
4. Key values with units, currency, period and comparison basis.
5. Supporting history, analytics and secondary actions.

Use the existing `--dv-*` tokens and Tailwind semantic mappings. Deep navy/slate and cool neutral surfaces carry structure; teal/cyan remain brand anchors; gold is a restrained accent. Status colour is semantic and always paired with text or an icon label. No decorative KPI gradients, unrelated card colours, glow-heavy effects or second spacing/radius scales.

## Workspace inventory

The inventory is an entry-point map, not permission to ignore nested tabs. Each row includes the main route/component surfaces found in the current source tree; every child tab and direct-entry route must be included in the actual browser pass.

| Surface | Primary implementation entry points | Must be checked |
|---|---|---|
| Clinic CRM | `src/layouts/IntelligenceLayout.tsx`; `src/pages/crm/Patients.tsx`, `Schedule.tsx`, `Cashier.tsx`, `DentalChart.tsx`, `MedicalCard.tsx`, `Visits.tsx`, `TreatmentPlans.tsx`, `Lab.tsx`, `Inventory.tsx`, `Staff.tsx`, `PriceList.tsx` | Patient search/profile, appointment calendar and booking, chair/doctor views, chart, treatment-plan progress, visits, lab handoff, inventory, staff and cashier |
| Diagnostic centre | `src/pages/diagnostics/DiagnosticsLayout.tsx`; `src/pages/diagnostics/workspace/DiagnosticWorkspace.tsx`; `workspace/config.ts`; `workspace/WorklistTab.tsx`, `ReferralsTab.tsx`, `Calendar`, `ServicesTab.tsx`, `PaymentsTab.tsx`, `CashierTab.tsx`, `FinanceTab.tsx`, `TeamTab.tsx`, `ModalitiesTab.tsx`, `PartnerLocationsTab.tsx` | Incoming referrals, worklist, modality and capacity, calendar, result delivery, direct bookings, services/prices, payment collection, settlements, staff and branch/location |
| Medical laboratory | `src/pages/diagnostics/MedicalLabWorkspace.tsx`, `MedicalLabCashRegister.tsx`, `DiagnosticWorkspace.tsx` | Direct intake, specimen/aliquot workflow, assignment, verification, QC, interpretation, results, order status, collection, refunds, payouts and period close |
| Dental laboratory | `src/pages/diagnostics/DentalLabPlatform.tsx`; `DentalLabDirectOrdersTab.tsx`, `DentalLabInquiriesTab.tsx`, `DentalLabMaterialsTab.tsx`, `DentalLabServicesTab.tsx` | Direct orders, clinic inquiries, case production status, service catalogue, material/stock, deadlines, delivery and payment |
| Partner / referral network | `src/pages/crm/PartnerNetwork.tsx`; `src/components/partner-network/PartnerNetworkPanel.tsx`, `PartnerAgreementsPanel.tsx`, `PartnerConnectionScopesPanel.tsx`; diagnostic partner location/finance tabs | Independent partner onboarding, clinic discovery, public/direct customer acquisition, agreements, branch links, service area, referral lifecycle and partner economics |
| Supplier workspace | `src/pages/supplier/SupplierWorkspace.tsx`, `SupplierTeamTab.tsx`, `src/pages/shop/ShopSuppliers.tsx` | Independent supplier profile, product catalogue, orders, stock, returns/disputes, team, promotions, cashback, wallet, settlements and analytics |
| Cross-workspace finance | `src/pages/crm/Cashier.tsx`, `ClinicBilling.tsx`, `src/pages/diagnostics/MedicalLabCashRegister.tsx`, `workspace/PartnerCashRegister.tsx`, `PartnerFinanceControls.tsx`, `DiagnosticSettlements.tsx`, `DiagnosticCenterPayouts.tsx`, `src/pages/superadmin/FinanceTab.tsx` | Cash received vs payable, payment state, fees/commission, refunds, payout requests, reconciliation, branch split, period closing, CSV/export and audit trail |
| Super Admin / Platform Owner | `src/pages/SuperAdmin.tsx`; `src/pages/superadmin/DiagnosticsTab.tsx`, `PartnersTab.tsx`, `MarketplaceTab.tsx`, `FinanceTab.tsx`, `BITab.tsx`, `DataIntelligenceTab.tsx`, `OpsTab.tsx`, `QualityCenterTab.tsx`, `AIGovernanceTab.tsx`, `PlatformAdminsTab.tsx`; `AuditLog`, `SecurityCompliance`, support and organization/person pages | Tenant overview, clinic/partner health, risk and alert triage, support queues, platform finance, BI/data, diagnostics catalogue, IAM/platform admins, owner-only governance, audit, security and AI quality |

The clinic, diagnostic centre, medical laboratory and dental laboratory are not interchangeable. Shared visual primitives are encouraged; their task language, data and action permissions remain domain-specific. Platform Owner and Super Admin remain distinct authority contexts; never merge their access model as a styling shortcut.

## Shared interface foundation

These components are shared across many workspaces and therefore have high leverage:

- `src/components/ui/ds/Card.tsx` — stable surface, consistent card headers/footers, responsive wrapping.
- `StatCard.tsx` — accessible clickable KPI, readable label/hint, tabular values, one lead KPI where appropriate.
- `DataTable.tsx` — labelled region/table, keyboard sorting, sort direction, keyboard row actions, no hijacking of nested buttons/links, readable empty state.
- `Skeleton.tsx`, `EmptyState.tsx`, `QueryError.tsx` — intentional loading, empty, retry and stale-data feedback.
- `Button.tsx`, `Input.tsx`, `Badge.tsx`, `Misc.tsx` — shared interaction geometry, visible focus, touch targets and semantic status.
- `Modal.tsx`, `Drawer.tsx`, `BottomSheet.tsx`, `Popover.tsx`, `Dropdown.tsx`, `Tooltip.tsx`, `Toast.tsx` — consistent layer order, focus and motion.

Charts must share axes, labels, legends, tooltip format, loading skeleton and empty/error behavior. Currency must display its currency; rates must say percent; time and turnaround must include their units. Charts must be tied to a period and an explainable data basis.

## State and workflow acceptance matrix

Every major page and tab must be inspected in these states where relevant:

- **Loading:** stable skeleton matching the final content geometry; never flash another tenant/branch's previous data.
- **Populated:** clear hierarchy, stable scan lines, no fake or placeholder metrics.
- **Empty / no results:** explain what is empty and the next valid action; do not show a success-looking zero when data is unavailable.
- **Error / stale:** identify the failed operation, disclose when content may be incomplete and provide a retry path.
- **Permission denied / read-only:** do not expose hidden data, counts or actions; explain the permission boundary without showing internals.
- **Submitting / processing:** prevent duplicate submissions after the request begins and show the operation being processed.
- **Success / completed:** show a clear result and the next workflow step.
- **Destructive / refund / payout / close period:** explain the business consequence and require the appropriate confirmation.

For finance, verify that totals and breakdowns reconcile after filter changes. Distinguish gross, fee, net, payable, paid, refunded and outstanding. Never imply a payment succeeded based solely on an enabled button or client-side optimistic state.

## Responsive and accessibility acceptance

Capture and inspect real rendered output at 390, 412, 768, 820, 1280, 1440 and 1920 CSS px, plus short landscape and safe-area devices. Record viewport, route, role, organization/branch context, test result and screenshot artifact.

- No essential tab, action, column, patient identity, amount or status may be clipped.
- Wide tables scroll inside a named region; the document itself remains horizontally stable.
- Touch targets are at least 44×44 CSS px for primary actions where practical.
- Interactive cards, data rows, sortable headers, menus, tabs and dialogs work by keyboard and touch.
- Reduced-motion preference removes nonessential movement without changing meaning.
- Light and dark themes preserve contrast, selection, disabled and semantic states.
- Russian and Kazakh copy must wrap without pushing controls off screen; dates, amounts and percentages use consistent locale-aware formatting.
- On workspace/branch switching, clear or key scoped queries before showing new data.

## Delivery sequence

1. **Shared foundations:** cards, KPI, tables, forms, status, skeleton/empty/error, chart shell, responsive primitives. Add regression tests before spreading changes across pages.
2. **Clinic CRM:** Patients, Schedule, Dental Chart, Treatment Plans, Visits, Lab handoff and cashier, including doctor/reception/cashier/director views.
3. **Diagnostics and laboratories:** shared diagnostic workspace plus center/medical lab/dental lab differences, direct intake and partner-facing flows.
4. **Partners and suppliers:** independent workspaces, onboarding, direct discovery/orders, partner locations, agreements, inventory, returns and supplier team.
5. **Finance cross-cut:** clinic and partner cash registers, fees, payouts, refunds, period close and reconciliation.
6. **Super Admin and Owner:** dashboard, support, partner/client operations, finance/BI, quality, IAM, audit and governance, preserving the authority boundary.
7. **Acceptance sweep:** mobile/tablet/desktop, both themes, all relevant states, keyboard, role/permission, branch switching, screenshots and E2E.

A phase is not complete because it compiles. Completion requires the task to be usable with real data under the correct role and scope, with browser evidence and regression tests. Keep this document updated as routes are completed; do not delete an inventory item simply because a shared component replaced its markup.


## Implementation log — 22 December 2026

**Status: implementation pass recorded; route-by-route browser acceptance remains open.**

The current pass in PR #372 adds or hardens the following:

- Workspace role guide: show the full step list, with a bounded internal scroll area on compact layouts and correct Russian step-count pluralization.
- Shared navigation: keep the selected deep-link tab visible in horizontally scrollable tab bars and preserve an accessible name in wrapped mode.
- Medical patient card: clinic-and-patient-scoped queries for diagnostics and assignments; distinguish loading, retryable errors and true empty states; hide cached cross-clinic history while revalidating.
- Medical-lab cash register: shared KPI cards, explicit loading/empty states, clear reconciliation status and no internal branch ID in the UI.
- Clinic inventory and staff: explicit keyboard-accessible primary actions; avoid wrapping nested action buttons in a parent button role.
- Clinic price list: scope asynchronous responses to the active clinic, do not show a previous clinic's prices during a switch, surface read failures, and only update local values or show success after the server confirms a save/reset.
- Shared query error state: 44 px minimum retry target for touch screens.

**Acceptance limitations:** these changes are not a claim that every route or workspace is commercially accepted. The visual and role design E2E gates are required on the latest HEAD. Manual browser inspection at 390/412/768/820/1280/1440/1920 px and screenshot review are still outstanding. The Vercel preview is currently blocked by the account's build-rate limit; no preview-based visual sign-off is recorded.


## Follow-up implementation pass — 22 December 2026

- Supplier workspace membership errors are now distinct from a confirmed empty membership list; transient failure must not open the onboarding form.
- Supplier profile and dashboard requests are independently evaluated. Missing profile/permissions or failed dashboard data are fail-closed rather than shown as zero/empty operations. Concurrent refreshes are generation-guarded in addition to the existing tenant/token guards.
- The clinic price list discards stale responses after a clinic switch, exposes explicit load failure/retry, and reports save/reset success only after the server confirms the operation. The contract assertion now matches the implemented clinic-aware loading state.
- Shared controls use a touch-first target layer: buttons and tabs reach 44 × 44 px, text/select/date fields reach at least 44 px high, and desktop density is unchanged. Cashier search and schedule view toggles are included.
- The QueryError retry action has a 44 px minimum height.

**Acceptance remains open:** latest HEAD must pass the full unit suite, role/context E2E, visual-agent and business-owner journeys. CI screenshot artifacts are available and reviewed; a live-preview manual sign-off is still blocked by the Vercel build-rate limit. No claim is made that all routes/workspaces are commercially accepted.


## Type-check correction — 22 December 2026

The first CI pass on the supplier/touch-target package found one TypeScript error in the PriceList save spinner's request-generation guard. The active generation is now captured before the mutation, and the loading indicator is reset on clinic scope changes. Full type-check and unit/E2E validation must complete on the resulting HEAD.
