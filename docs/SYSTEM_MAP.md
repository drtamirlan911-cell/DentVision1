# DentVision System Map

> Generated from repository state

## Summary

- Mounted routers: **73**
- Unique route handlers: **871**
- Registered HTTP routes after mount: **779**
- Routes without detected web/mobile consumer: **120**
- Prisma models: **192**
- Background jobs: **13**
- Permission roles: **12**

## Canonical request context

```text
Identity -> Active Workspace -> Organization -> Branch -> Role -> Permission -> Data Scope -> AI Context -> AI Session -> Tool -> Audit -> E2E -> Visual Evidence -> Release
```

## Mounted routers

| Prefix | Router | Handlers | No detected consumer |
|---|---|---:|---:|
| /api | compatRouter | 0 | 0 |
| /api/auth | authRouter | 12 | 1 |
| /api/iam | iamRouter | 17 | 1 |
| /api/clinics | clinicsRouter | 10 | 0 |
| /api/patients | patientsRouter | 17 | 3 |
| /api/appointments | appointmentsRouter | 6 | 1 |
| /api/medical | medicalRouter | 15 | 4 |
| /api/billing | billingRouter | 12 | 4 |
| /api/payments | paymentsRouter | 6 | 2 |
| /api/subscriptions | subscriptionsRouter | 2 | 1 |
| /api/clinic-billing | clinicBillingRouter | 5 | 1 |
| /api/inventory | inventoryRouter | 8 | 0 |
| /api/stock-rules | stockRulesRouter | 4 | 0 |
| /api/marketing | marketingRouter | 9 | 0 |
| /api/shop | shopRouter | 39 | 3 |
| /api/suppliers | suppliersRouter | 10 | 3 |
| /api/supplier | supplierWorkspaceRouter | 30 | 0 |
| /api/lecturer | lecturerRouter | 10 | 0 |
| /api/school | schoolRouter | 34 | 0 |
| /api/dentcash | dentcashRouter | 4 | 1 |
| /api/academies | academiesRouter | 5 | 0 |
| /api/lecturers | lecturersRouter | 6 | 2 |
| /api/ai | aiRouter | 23 | 2 |
| /api/guest | guestRouter | 2 | 2 |
| /api/analytics | ecosystemRouter | 1 | 1 |
| /api/analytics | analyticsRouter | 4 | 4 |
| /api/compliance | complianceRouter | 14 | 2 |
| /api/notifications | notificationsRouter | 9 | 0 |
| /api/files | filesRouter | 8 | 1 |
| /api/documents | filesRouter | 8 | 7 |
| /api/audit | auditRouter | 2 | 0 |
| /api/admin | adminRouter | 24 | 2 |
| /api/crm | crmRouter | 13 | 0 |
| /api/crm | crmOpsRouter | 16 | 0 |
| /api/crm | remindersRouter | 7 | 4 |
| /api/crm/cases | treatmentCaseRouter | 7 | 0 |
| /api/crm | chairsRouter | 3 | 0 |
| /api/lab-orders | labRouter | 6 | 0 |
| /api/community | communityRouter | 12 | 0 |
| /api/public | publicRouter | 11 | 6 |
| /api/public | publicDiagnosticsBookingRouter | 16 | 7 |
| /api/public | publicDentalLabRouter | 4 | 0 |
| /api/public | diagnosticBookingReferralRouter | 2 | 2 |
| /api/profile | profileRouter | 13 | 1 |
| /api/jobs | jobsRouter | 23 | 1 |
| /api/ops/suppliers | opsSuppliersRouter | 5 | 0 |
| /api/ops | opsHubRouter | 11 | 0 |
| /api/quality | qualityRouter | 1 | 0 |
| /api/support | supportRouter | 7 | 0 |
| /api/bi | biRouter | 18 | 4 |
| /api/diagnostics | diagnosticsRouter | 63 | 11 |
| /api/legal | legalRouter | 33 | 8 |
| /api/partner/legal | legalPartnerRouter | 0 | 0 |
| /api/finance | financeRouter | 22 | 10 |
| /api/disputes | disputesRouter | 3 | 0 |
| /api/ai-admin/webhook | webhookGatewayRouter | 0 | 0 |
| /api/ai-governance | aiGovernanceRouter | 3 | 1 |
| /api/meta | metaRouter | 5 | 2 |
| /api/organizations | organizationsRouter | 15 | 3 |
| /api/persons | personsRouter | 5 | 0 |
| /api/branches | branchesRouter | 10 | 0 |
| /api/patient-portal/ai | aiPatientRouter | 4 | 0 |
| /api/patient-portal/presentation | patientPresentationRouter | 4 | 0 |
| /api/patient-portal/conversation | patientConversationRouter | 4 | 1 |
| /api/patient-portal | patientPortalRouter | 24 | 4 |
| /api/cross-clinic | crossClinicRouter | 3 | 0 |
| /api/patient-inbox | patientInboxRouter | 9 | 3 |
| /api/developer | developerRouter | 6 | 0 |
| /api/v1 | v1Router | 1 | 1 |
| /api/partners | partnersRouter | 9 | 0 |
| /api/partner-network | partnerNetworkRouter | 15 | 2 |
| /api/workflows | workflowRouter | 5 | 0 |
| /api/data | dataRouter | 5 | 1 |

### Repeated mounts

- filesRouter — 2 mounts: /api/files, /api/documents

## Background jobs

- aiApprovalSweeper.ts
- aiEmployeeHeartbeat.ts
- biSnapshotCron.ts
- partnerBranchSubscriptionCron.ts
- partnerEconomicsReconciliationCron.ts
- patientConversationOnCall.ts
- paymentReconciliation.ts
- payoutReadinessCron.ts
- recallAgent.ts
- reminderCron.ts
- settlementCron.ts
- subscriptionCron.ts
- workflowRetry.ts

> **Generated** `npm run system-map` from source code.
> Do not edit manually — rerun the generator.
> Judgments belong in `SYSTEM_AUDIT.md`; this file contains only facts derivable from code.
