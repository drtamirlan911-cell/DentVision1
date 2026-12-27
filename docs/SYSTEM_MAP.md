## Summary

- Mounted routers: **73**
- Unique route declarations reachable from the backend entrypoint: **882**
- Mounted route occurrences after router prefixes: **900**
- Extracted client request contracts: **952** across **56** source files
- Routes with static client path and HTTP-method matches: **400**
- Routes with dynamic/template client and HTTP-method matches: **356**
- Routes with a path match but incompatible client HTTP method: **0**
- Routes without a detected client path/method contract: **144**
- Routes whose server path is dynamic or unsupported: **0**
- Prisma models: **193**
- Compiled role keys in ROLE_PERMISSIONS: **12**

## Mounted API routers

| Prefix | Router | Source | Routes | Static method matches | Dynamic method matches | Method mismatch | No contract match |
|---|---|---|---:|---:|---:|---:|---:|
| /api | compatRouter | dentvision-backend/src/compat/compatRouter.ts | 4 | 3 | 0 | 0 | 1 |
| /api/auth | authRouter | dentvision-backend/src/modules/auth/auth.routes.ts | 12 | 11 | 1 | 0 | 0 |
| /api/iam | iamRouter | dentvision-backend/src/modules/iam/iam.routes.ts | 17 | 9 | 7 | 0 | 1 |
| /api/clinics | clinicsRouter | dentvision-backend/src/modules/clinics/clinics.routes.ts | 10 | 1 | 8 | 0 | 1 |
| /api/patients | patientsRouter | dentvision-backend/src/modules/patients/patients.routes.ts | 17 | 3 | 10 | 0 | 4 |
| /api/appointments | appointmentsRouter | dentvision-backend/src/modules/appointments/appointments.routes.ts | 6 | 3 | 2 | 0 | 1 |
| /api/medical | medicalRouter | dentvision-backend/src/modules/medical/medical.routes.ts | 15 | 6 | 4 | 0 | 5 |
| /api/billing | billingRouter | dentvision-backend/src/modules/billing/billing.routes.ts | 12 | 4 | 2 | 0 | 6 |
| /api/payments | paymentsRouter | dentvision-backend/src/modules/payments/payments.routes.ts | 6 | 1 | 3 | 0 | 2 |
| /api/subscriptions | subscriptionsRouter | dentvision-backend/src/modules/billing/subscriptions.routes.ts | 2 | 0 | 0 | 0 | 2 |
| /api/clinic-billing | clinicBillingRouter | dentvision-backend/src/modules/billing/clinicBilling.routes.ts | 5 | 3 | 1 | 0 | 1 |
| /api/inventory | inventoryRouter | dentvision-backend/src/modules/inventory/inventory.routes.ts | 8 | 3 | 4 | 0 | 1 |
| /api/stock-rules | stockRulesRouter | dentvision-backend/src/modules/inventory/deductionRules.routes.ts | 4 | 3 | 1 | 0 | 0 |
| /api/marketing | marketingRouter | dentvision-backend/src/modules/marketing/marketing.routes.ts | 9 | 4 | 5 | 0 | 0 |
| /api/shop | shopRouter | dentvision-backend/src/modules/shop/shop.routes.ts | 39 | 24 | 11 | 0 | 4 |
| /api/suppliers | suppliersRouter | dentvision-backend/src/modules/suppliers/suppliers.routes.ts | 10 | 2 | 1 | 0 | 7 |
| /api/supplier | supplierWorkspaceRouter | dentvision-backend/src/modules/supplier-workspace/workspace.routes.ts | 30 | 18 | 12 | 0 | 0 |
| /api/lecturer | lecturerRouter | dentvision-backend/src/modules/school-workspace/lecturer.routes.ts | 10 | 8 | 2 | 0 | 0 |
| /api/school | schoolRouter | dentvision-backend/src/modules/school/school.routes.ts | 34 | 20 | 14 | 0 | 0 |
| /api/dentcash | dentcashRouter | dentvision-backend/src/modules/dentcash/dentcash.routes.ts | 4 | 3 | 0 | 0 | 1 |
| /api/academies | academiesRouter | dentvision-backend/src/modules/academy/academy.routes.ts | 5 | 2 | 2 | 0 | 1 |
| /api/lecturers | lecturersRouter | dentvision-backend/src/modules/academy/academy.routes.ts | 6 | 2 | 2 | 0 | 2 |
| /api/ai | aiRouter | dentvision-backend/src/modules/ai/ai.routes.ts | 33 | 21 | 8 | 0 | 4 |
| /api/guest | guestRouter | dentvision-backend/src/modules/guest/guest.routes.ts | 2 | 2 | 0 | 0 | 0 |
| /api/analytics | ecosystemRouter | dentvision-backend/src/modules/analytics/ecosystem.routes.ts | 1 | 0 | 0 | 0 | 1 |
| /api/analytics | analyticsRouter | dentvision-backend/src/modules/analytics/analytics.routes.ts | 4 | 4 | 0 | 0 | 0 |
| /api/compliance | complianceRouter | dentvision-backend/src/modules/compliance/compliance.routes.ts | 15 | 9 | 3 | 0 | 3 |
| /api/notifications | notificationsRouter | dentvision-backend/src/modules/notifications/notifications.routes.ts | 9 | 7 | 2 | 0 | 0 |
| /api/files | filesRouter | dentvision-backend/src/modules/files/files.routes.ts | 8 | 2 | 4 | 0 | 2 |
| /api/documents | filesRouter | dentvision-backend/src/modules/files/files.routes.ts | 8 | 0 | 0 | 0 | 8 |
| /api/audit | auditRouter | dentvision-backend/src/modules/audit/audit.routes.ts | 2 | 2 | 0 | 0 | 0 |
| /api/admin | adminRouter | dentvision-backend/src/modules/admin/admin.routes.ts | 24 | 9 | 12 | 0 | 3 |
| /api/crm | crmRouter | dentvision-backend/src/modules/crm/crm.routes.ts | 13 | 2 | 11 | 0 | 0 |
| /api/crm | crmOpsRouter | dentvision-backend/src/modules/crm/ops.routes.ts | 16 | 10 | 5 | 0 | 1 |
| /api/crm | remindersRouter | dentvision-backend/src/modules/crm/reminders.routes.ts | 7 | 3 | 0 | 0 | 4 |
| /api/crm/cases | treatmentCaseRouter | dentvision-backend/src/modules/crm/treatmentCase.routes.ts | 7 | 0 | 3 | 0 | 4 |
| /api/crm | chairsRouter | dentvision-backend/src/modules/crm/chairs.routes.ts | 3 | 2 | 1 | 0 | 0 |
| /api/lab-orders | labRouter | dentvision-backend/src/modules/lab/lab.routes.ts | 70 | 34 | 36 | 0 | 0 |
| /api/community | communityRouter | dentvision-backend/src/modules/community/community.routes.ts | 12 | 6 | 6 | 0 | 0 |
| /api/public | publicRouter | dentvision-backend/src/modules/public/public.routes.ts | 12 | 2 | 8 | 0 | 2 |
| /api/public | publicDiagnosticsBookingRouter | dentvision-backend/src/modules/public/publicDiagnosticsBooking.routes.ts | 16 | 0 | 12 | 0 | 4 |
| /api/public | publicDentalLabRouter | dentvision-backend/src/modules/public/publicDentalLab.routes.ts | 4 | 0 | 3 | 0 | 1 |
| /api/public | diagnosticBookingReferralRouter | dentvision-backend/src/modules/public/diagnosticBookingReferral.routes.ts | 2 | 0 | 0 | 0 | 2 |
| /api/profile | profileRouter | dentvision-backend/src/modules/profile/profile.routes.ts | 13 | 7 | 5 | 0 | 1 |
| /api/jobs | jobsRouter | dentvision-backend/src/modules/jobs/jobs.routes.ts | 23 | 12 | 10 | 0 | 1 |
| /api/ops/suppliers | opsSuppliersRouter | dentvision-backend/src/modules/ops/ops.suppliers.routes.ts | 5 | 1 | 4 | 0 | 0 |
| /api/ops | opsHubRouter | dentvision-backend/src/modules/ops/ops.hub.routes.ts | 11 | 6 | 5 | 0 | 0 |
| /api/quality | qualityRouter | dentvision-backend/src/modules/quality/quality.routes.ts | 1 | 1 | 0 | 0 | 0 |
| /api/support | supportRouter | dentvision-backend/src/modules/support/support.routes.ts | 7 | 4 | 3 | 0 | 0 |
| /api/bi | biRouter | dentvision-backend/src/modules/bi/bi.routes.ts | 18 | 13 | 2 | 0 | 3 |
| /api/diagnostics | diagnosticsRouter | dentvision-backend/src/modules/diagnostics/diagnostics.routes.ts | 63 | 16 | 45 | 0 | 2 |
| /api/legal | router | dentvision-backend/src/modules/legal/legal.routes.ts | 34 | 17 | 9 | 0 | 8 |
| /api/partner/legal | router | dentvision-backend/src/modules/legal/legal.partner.routes.ts | 10 | 7 | 3 | 0 | 0 |
| /api/finance | financeRouter | dentvision-backend/src/modules/finance/finance.routes.ts | 22 | 9 | 3 | 0 | 10 |
| /api/disputes | disputesRouter | dentvision-backend/src/modules/finance/disputes.routes.ts | 3 | 1 | 1 | 0 | 1 |
| /api/ai-admin/webhook | webhookGatewayRouter | dentvision-backend/src/modules/ai-admin/webhook/webhook.gateway.ts | 4 | 0 | 0 | 0 | 4 |
| /api/ai-governance | aiGovernanceRouter | dentvision-backend/src/modules/ai-governance/ai-governance.routes.ts | 3 | 1 | 1 | 0 | 1 |
| /api/meta | metaRouter | dentvision-backend/src/modules/meta-oauth/meta.routes.ts | 5 | 2 | 1 | 0 | 2 |
| /api/organizations | organizationsRouter | dentvision-backend/src/modules/organizations/organizations.routes.ts | 25 | 9 | 7 | 0 | 9 |
| /api/persons | personsRouter | dentvision-backend/src/modules/persons/persons.routes.ts | 5 | 2 | 3 | 0 | 0 |
| /api/branches | branchesRouter | dentvision-backend/src/modules/branches/branches.routes.ts | 10 | 2 | 7 | 0 | 1 |
| /api/patient-portal/ai | aiPatientRouter | dentvision-backend/src/modules/ai-patient/aiPatient.routes.ts | 4 | 4 | 0 | 0 | 0 |
| /api/patient-portal/presentation | patientPresentationRouter | dentvision-backend/src/modules/patient-presentation/patientPresentation.routes.ts | 4 | 1 | 3 | 0 | 0 |
| /api/patient-portal/conversation | patientConversationRouter | dentvision-backend/src/modules/patient-conversation/patientConversation.routes.ts | 4 | 3 | 0 | 0 | 1 |
| /api/patient-portal | patientPortalRouter | dentvision-backend/src/modules/patient-portal/patientPortal.routes.ts | 25 | 7 | 4 | 0 | 14 |
| /api/cross-clinic | crossClinicRouter | dentvision-backend/src/modules/cross-clinic/cross-clinic.routes.ts | 3 | 1 | 2 | 0 | 0 |
| /api/patient-inbox | patientInboxRouter | dentvision-backend/src/modules/patient-conversation/patientInbox.routes.ts | 9 | 2 | 4 | 0 | 3 |
| /api/developer | developerRouter | dentvision-backend/src/modules/developer/developer.routes.ts | 6 | 3 | 3 | 0 | 0 |
| /api/v1 | v1Router | dentvision-backend/src/modules/developer/v1.routes.ts | 1 | 0 | 0 | 0 | 1 |
| /api/partner-network | partnerNetworkRouter | dentvision-backend/src/modules/partner-network/partnerNetwork.routes.ts | 27 | 10 | 16 | 0 | 1 |
| /api/partners | partnersRouter | dentvision-backend/src/modules/partners/partners.routes.ts | 9 | 4 | 5 | 0 | 0 |
| /api/workflows | workflowRouter | dentvision-backend/src/modules/workflow/workflow.routes.ts | 5 | 2 | 3 | 0 | 0 |
| /api/data | dataRouter | dentvision-backend/src/modules/data/data.routes.ts | 5 | 4 | 1 | 0 | 0 |

## Server paths without a detected client contract

These routes have no statically detected web or Android request with a compatible path and method. They may be external integrations, generated clients, other server-to-server consumers, or unsupported client call shapes; this is not proof of dead code.

| Server method | Mounted path | Router | Source |
|---|---|---|---|
| POST | /api/academies/register | academiesRouter | dentvision-backend/src/modules/academy/academy.routes.ts |
| POST | /api/admin/reset-demo | adminRouter | dentvision-backend/src/modules/admin/admin.routes.ts |
| GET | /api/admin/test-accounts | adminRouter | dentvision-backend/src/modules/admin/admin.routes.ts |
| GET | /api/admin/users/:id | adminRouter | dentvision-backend/src/modules/admin/admin.routes.ts |
| GET | /api/ai-admin/webhook/instagram | webhookGatewayRouter | dentvision-backend/src/modules/ai-admin/webhook/webhook.gateway.ts |
| POST | /api/ai-admin/webhook/instagram | webhookGatewayRouter | dentvision-backend/src/modules/ai-admin/webhook/webhook.gateway.ts |
| GET | /api/ai-admin/webhook/whatsapp | webhookGatewayRouter | dentvision-backend/src/modules/ai-admin/webhook/webhook.gateway.ts |
| POST | /api/ai-admin/webhook/whatsapp | webhookGatewayRouter | dentvision-backend/src/modules/ai-admin/webhook/webhook.gateway.ts |
| POST | /api/ai-governance/course/outline | aiGovernanceRouter | dentvision-backend/src/modules/ai-governance/ai-governance.routes.ts |
| GET | /api/ai/notifications/stats | router | dentvision-backend/src/modules/ai/ai.notifications.routes.ts |
| GET | /api/ai/notifications/stream | router | dentvision-backend/src/modules/ai/ai.notifications.routes.ts |
| POST | /api/ai/session | aiRouter | dentvision-backend/src/modules/ai/ai.routes.ts |
| GET | /api/ai/twin/proactive | aiRouter | dentvision-backend/src/modules/ai/ai.routes.ts |
| GET | /api/analytics/ecosystem | ecosystemRouter | dentvision-backend/src/modules/analytics/ecosystem.routes.ts |
| PATCH | /api/appointments/:id/status | appointmentsRouter | dentvision-backend/src/modules/appointments/appointments.routes.ts |
| GET | /api/bi/customer-metrics/:clinicId/history | biRouter | dentvision-backend/src/modules/bi/bi.routes.ts |
| GET | /api/bi/saas-metrics/history | biRouter | dentvision-backend/src/modules/bi/bi.routes.ts |
| GET | /api/bi/snapshots | biRouter | dentvision-backend/src/modules/bi/bi.routes.ts |
| POST | /api/billing/invoices/:id/refund | billingRouter | dentvision-backend/src/modules/billing/billing.routes.ts |
| GET | /api/billing/invoices/:id | billingRouter | dentvision-backend/src/modules/billing/billing.routes.ts |
| PATCH | /api/billing/invoices/:id | billingRouter | dentvision-backend/src/modules/billing/billing.routes.ts |
| POST | /api/billing/patients/:patientId/prepayment/refund | billingRouter | dentvision-backend/src/modules/billing/billing.routes.ts |
| POST | /api/billing/patients/:patientId/prepayment | billingRouter | dentvision-backend/src/modules/billing/billing.routes.ts |
| GET | /api/billing/summary | billingRouter | dentvision-backend/src/modules/billing/billing.routes.ts |
| GET | /api/branches/billing-quote | branchesRouter | dentvision-backend/src/modules/branches/branches.routes.ts |
| POST | /api/clinic-billing/cron | clinicBillingRouter | dentvision-backend/src/modules/billing/clinicBilling.routes.ts |
| POST | /api/clinics | clinicsRouter | dentvision-backend/src/modules/clinics/clinics.routes.ts |
| GET | /api/compliance/checks | complianceRouter | dentvision-backend/src/modules/compliance/compliance.routes.ts |
| POST | /api/compliance/checks | complianceRouter | dentvision-backend/src/modules/compliance/compliance.routes.ts |
| POST | /api/compliance/medical/log | complianceRouter | dentvision-backend/src/modules/compliance/compliance.routes.ts |
| DELETE | /api/crm/cases/:id | treatmentCaseRouter | dentvision-backend/src/modules/crm/treatmentCase.routes.ts |
| PATCH | /api/crm/cases/:id | treatmentCaseRouter | dentvision-backend/src/modules/crm/treatmentCase.routes.ts |
| GET | /api/crm/cases | treatmentCaseRouter | dentvision-backend/src/modules/crm/treatmentCase.routes.ts |
| POST | /api/crm/cases | treatmentCaseRouter | dentvision-backend/src/modules/crm/treatmentCase.routes.ts |
| POST | /api/crm/reminders/cron | remindersRouter | dentvision-backend/src/modules/crm/reminders.routes.ts |
| PATCH | /api/crm/waiting-list/:id | crmOpsRouter | dentvision-backend/src/modules/crm/ops.routes.ts |
| PATCH | /api/crm/waitlist/:id | remindersRouter | dentvision-backend/src/modules/crm/reminders.routes.ts |
| GET | /api/crm/waitlist | remindersRouter | dentvision-backend/src/modules/crm/reminders.routes.ts |
| POST | /api/crm/waitlist | remindersRouter | dentvision-backend/src/modules/crm/reminders.routes.ts |
| POST | /api/dentcash/platform-rules | dentcashRouter | dentvision-backend/src/modules/dentcash/dentcash.routes.ts |
| GET | /api/diagnostics/laboratories/:id | diagnosticsRouter | dentvision-backend/src/modules/diagnostics/diagnostics.routes.ts |
| POST | /api/diagnostics/referrals/:id/confirm-ai-result | diagnosticsRouter | dentvision-backend/src/modules/diagnostics/diagnostics.routes.ts |
| POST | /api/disputes | disputesRouter | dentvision-backend/src/modules/finance/disputes.routes.ts |
| GET | /api/documents/:id/content | filesRouter | dentvision-backend/src/modules/files/files.routes.ts |
| DELETE | /api/documents/:id | filesRouter | dentvision-backend/src/modules/files/files.routes.ts |
| GET | /api/documents/:id | filesRouter | dentvision-backend/src/modules/files/files.routes.ts |
| POST | /api/documents/documents/:id/send-signature | filesRouter | dentvision-backend/src/modules/files/files.routes.ts |
| POST | /api/documents/documents/:id/sign | filesRouter | dentvision-backend/src/modules/files/files.routes.ts |
| POST | /api/documents/documents | filesRouter | dentvision-backend/src/modules/files/files.routes.ts |
| POST | /api/documents/upload | filesRouter | dentvision-backend/src/modules/files/files.routes.ts |
| GET | /api/documents | filesRouter | dentvision-backend/src/modules/files/files.routes.ts |
| GET | /api/files/:id | filesRouter | dentvision-backend/src/modules/files/files.routes.ts |
| POST | /api/files/upload | filesRouter | dentvision-backend/src/modules/files/files.routes.ts |
| GET | /api/finance/expenses | financeRouter | dentvision-backend/src/modules/finance/finance.routes.ts |
| POST | /api/finance/expenses | financeRouter | dentvision-backend/src/modules/finance/finance.routes.ts |
| GET | /api/finance/partner-economics/dashboard | financeRouter | dentvision-backend/src/modules/finance/finance.routes.ts |
| GET | /api/finance/partner-economics/reconciliation | financeRouter | dentvision-backend/src/modules/finance/finance.routes.ts |
| GET | /api/finance/partner-economics/transparency | financeRouter | dentvision-backend/src/modules/finance/finance.routes.ts |
| GET | /api/finance/partners/:vertical/:partnerId/ledger | financeRouter | dentvision-backend/src/modules/finance/finance.routes.ts |
| GET | /api/finance/partners/:vertical/:partnerId/period-closes | financeRouter | dentvision-backend/src/modules/finance/finance.routes.ts |
| POST | /api/finance/partners/:vertical/:partnerId/period-closes | financeRouter | dentvision-backend/src/modules/finance/finance.routes.ts |
| POST | /api/finance/partners/:vertical/:partnerId/refunds | financeRouter | dentvision-backend/src/modules/finance/finance.routes.ts |
| POST | /api/finance/sales | financeRouter | dentvision-backend/src/modules/finance/finance.routes.ts |
| GET | /api/iam/permissions | iamRouter | dentvision-backend/src/modules/iam/iam.routes.ts |
| GET | /api/inventory/low-stock | inventoryRouter | dentvision-backend/src/modules/inventory/inventory.routes.ts |
| POST | /api/jobs/employers/register | jobsRouter | dentvision-backend/src/modules/jobs/jobs.routes.ts |
| POST | /api/lecturers/:id/verifications | lecturersRouter | dentvision-backend/src/modules/academy/academy.routes.ts |
| GET | /api/lecturers/:id | lecturersRouter | dentvision-backend/src/modules/academy/academy.routes.ts |
| GET | /api/legal/documents/:id/export | router | dentvision-backend/src/modules/legal/legal.routes.ts |
| POST | /api/legal/documents/:id/version | router | dentvision-backend/src/modules/legal/legal.routes.ts |
| GET | /api/legal/documents/:id | router | dentvision-backend/src/modules/legal/legal.routes.ts |
| GET | /api/legal/invoices/:id | router | dentvision-backend/src/modules/legal/legal.routes.ts |
| GET | /api/legal/partners/:id | router | dentvision-backend/src/modules/legal/legal.routes.ts |
| GET | /api/legal/settings | router | dentvision-backend/src/modules/legal/legal.routes.ts |
| GET | /api/legal/templates/:id | router | dentvision-backend/src/modules/legal/legal.routes.ts |
| PUT | /api/legal/templates/:id | router | dentvision-backend/src/modules/legal/legal.routes.ts |
| GET | /api/live | app | dentvision-backend/src/app.ts |
| GET | /api/medical/teeth/:patientId | medicalRouter | dentvision-backend/src/modules/medical/medical.routes.ts |
| POST | /api/medical/teeth | medicalRouter | dentvision-backend/src/modules/medical/medical.routes.ts |
| PATCH | /api/medical/treatment-plan/:id | medicalRouter | dentvision-backend/src/modules/medical/medical.routes.ts |
| GET | /api/medical/treatment-plan/:patientId | medicalRouter | dentvision-backend/src/modules/medical/medical.routes.ts |
| GET | /api/medical/visits/:patientId | medicalRouter | dentvision-backend/src/modules/medical/medical.routes.ts |
| GET | /api/meta/callback | metaRouter | dentvision-backend/src/modules/meta-oauth/meta.routes.ts |
| POST | /api/meta/refresh | metaRouter | dentvision-backend/src/modules/meta-oauth/meta.routes.ts |
| POST | /api/organizations/:id/restore | organizationsRouter | dentvision-backend/src/modules/organizations/organizations.routes.ts |
| POST | /api/organizations/:id/verification | organizationsRouter | dentvision-backend/src/modules/organizations/organizations.routes.ts |
| POST | /api/organizations/branches/:id/default | branchesRouter | dentvision-backend/src/modules/branches/branches.routes.ts |
| PATCH | /api/organizations/branches/:id/members/:userId/status | branchesRouter | dentvision-backend/src/modules/branches/branches.routes.ts |
| DELETE | /api/organizations/branches/:id/members/:userId | branchesRouter | dentvision-backend/src/modules/branches/branches.routes.ts |
| GET | /api/organizations/branches/:id/members | branchesRouter | dentvision-backend/src/modules/branches/branches.routes.ts |
| POST | /api/organizations/branches/:id/workspace | branchesRouter | dentvision-backend/src/modules/branches/branches.routes.ts |
| GET | /api/organizations/branches/billing-quote | branchesRouter | dentvision-backend/src/modules/branches/branches.routes.ts |
| GET | /api/organizations/verification/queue | organizationsRouter | dentvision-backend/src/modules/organizations/organizations.routes.ts |
| POST | /api/partner-network/locations/:id/review | partnerNetworkRouter | dentvision-backend/src/modules/partner-network/partnerNetwork.routes.ts |
| POST | /api/patient-inbox/escalations/:id/resolve | patientInboxRouter | dentvision-backend/src/modules/patient-conversation/patientInbox.routes.ts |
| GET | /api/patient-inbox/escalations | patientInboxRouter | dentvision-backend/src/modules/patient-conversation/patientInbox.routes.ts |
| GET | /api/patient-inbox/stream | patientInboxRouter | dentvision-backend/src/modules/patient-conversation/patientInbox.routes.ts |
| POST | /api/patient-portal/appointments/:id/cancel | patientPortalRouter | dentvision-backend/src/modules/patient-portal/patientPortal.routes.ts |
| GET | /api/patient-portal/appointments | patientPortalRouter | dentvision-backend/src/modules/patient-portal/patientPortal.routes.ts |
| POST | /api/patient-portal/claim | patientPortalRouter | dentvision-backend/src/modules/patient-portal/patientPortal.routes.ts |
| GET | /api/patient-portal/clinics | patientPortalRouter | dentvision-backend/src/modules/patient-portal/patientPortal.routes.ts |
| GET | /api/patient-portal/conversation/stream | patientConversationRouter | dentvision-backend/src/modules/patient-conversation/patientConversation.routes.ts |
| GET | /api/patient-portal/diagnostics | patientPortalRouter | dentvision-backend/src/modules/patient-portal/patientPortal.routes.ts |
| GET | /api/patient-portal/documents | patientPortalRouter | dentvision-backend/src/modules/patient-portal/patientPortal.routes.ts |
| GET | /api/patient-portal/invoices | patientPortalRouter | dentvision-backend/src/modules/patient-portal/patientPortal.routes.ts |
| PUT | /api/patient-portal/me/profile | patientPortalRouter | dentvision-backend/src/modules/patient-portal/patientPortal.routes.ts |
| GET | /api/patient-portal/me/summary | patientPortalRouter | dentvision-backend/src/modules/patient-portal/patientPortal.routes.ts |
| GET | /api/patient-portal/medical-history | patientPortalRouter | dentvision-backend/src/modules/patient-portal/patientPortal.routes.ts |
| GET | /api/patient-portal/me | patientPortalRouter | dentvision-backend/src/modules/patient-portal/patientPortal.routes.ts |
| GET | /api/patient-portal/treatment-plans | patientPortalRouter | dentvision-backend/src/modules/patient-portal/patientPortal.routes.ts |
| GET | /api/patient-portal/treatments | patientPortalRouter | dentvision-backend/src/modules/patient-portal/patientPortal.routes.ts |
| GET | /api/patient-portal/visits | patientPortalRouter | dentvision-backend/src/modules/patient-portal/patientPortal.routes.ts |
| GET | /api/patients/:id/history | patientsRouter | dentvision-backend/src/modules/patients/patients.routes.ts |
| GET | /api/patients/:id/images | patientsRouter | dentvision-backend/src/modules/patients/patients.routes.ts |
| POST | /api/patients/:id/portal-invitation | patientsRouter | dentvision-backend/src/modules/patients/patients.routes.ts |
| GET | /api/patients/:id/treatment-plan | patientsRouter | dentvision-backend/src/modules/patients/patients.routes.ts |
| POST | /api/payments/callbacks/kaspi/clinic/:clinicId | paymentsRouter | dentvision-backend/src/modules/payments/payments.routes.ts |
| POST | /api/payments/callbacks/kaspi | paymentsRouter | dentvision-backend/src/modules/payments/payments.routes.ts |
| POST | /api/profile/professional/onboard | profileRouter | dentvision-backend/src/modules/profile/profile.routes.ts |
| POST | /api/public/dental-labs/:labId/quote-requests | publicDentalLabRouter | dentvision-backend/src/modules/public/publicDentalLab.routes.ts |
| POST | /api/public/diagnostics/center/:centerId/bookings/:bookingId/link-referral | diagnosticBookingReferralRouter | dentvision-backend/src/modules/public/diagnosticBookingReferral.routes.ts |
| GET | /api/public/diagnostics/center/:centerId/bookings/:bookingId/referral | diagnosticBookingReferralRouter | dentvision-backend/src/modules/public/diagnosticBookingReferral.routes.ts |
| GET | /api/public/medical-labs/direct-intakes/:id/status | publicDiagnosticsBookingRouter | dentvision-backend/src/modules/public/publicDiagnosticsBooking.routes.ts |
| POST | /api/public/medical-labs/direct-intakes/:id/status | publicDiagnosticsBookingRouter | dentvision-backend/src/modules/public/publicDiagnosticsBooking.routes.ts |
| POST | /api/public/medical-labs/direct-intakes | publicDiagnosticsBookingRouter | dentvision-backend/src/modules/public/publicDiagnosticsBooking.routes.ts |
| GET | /api/public/medical-labs/discover | publicDiagnosticsBookingRouter | dentvision-backend/src/modules/public/publicDiagnosticsBooking.routes.ts |
| GET | /api/public/privacy | publicRouter | dentvision-backend/src/modules/public/public.routes.ts |
| GET | /api/public/terms | publicRouter | dentvision-backend/src/modules/public/public.routes.ts |
| GET | /api/ready | app | dentvision-backend/src/app.ts |
| GET | /api/service-access/public/:clinicId | compatRouter | dentvision-backend/src/compat/compatRouter.ts |
| GET | /api/shop/delivery-calc | shopRouter | dentvision-backend/src/modules/shop/shop.routes.ts |
| POST | /api/shop/orders/:id/returns | shopRouter | dentvision-backend/src/modules/shop/shop.routes.ts |
| GET | /api/shop/products/:id/offers | shopRouter | dentvision-backend/src/modules/shop/shop.routes.ts |
| GET | /api/shop/reviews | shopRouter | dentvision-backend/src/modules/shop/shop.routes.ts |
| GET | /api/subscriptions/:ownerType/:ownerId | subscriptionsRouter | dentvision-backend/src/modules/billing/subscriptions.routes.ts |
| POST | /api/subscriptions | subscriptionsRouter | dentvision-backend/src/modules/billing/subscriptions.routes.ts |
| POST | /api/suppliers/:id/documents | suppliersRouter | dentvision-backend/src/modules/suppliers/suppliers.routes.ts |
| DELETE | /api/suppliers/:id/members/:userId | suppliersRouter | dentvision-backend/src/modules/suppliers/suppliers.routes.ts |
| GET | /api/suppliers/:id/members | suppliersRouter | dentvision-backend/src/modules/suppliers/suppliers.routes.ts |
| POST | /api/suppliers/:id/status | suppliersRouter | dentvision-backend/src/modules/suppliers/suppliers.routes.ts |
| GET | /api/suppliers/:id | suppliersRouter | dentvision-backend/src/modules/suppliers/suppliers.routes.ts |
| PATCH | /api/suppliers/:id | suppliersRouter | dentvision-backend/src/modules/suppliers/suppliers.routes.ts |
| POST | /api/suppliers | suppliersRouter | dentvision-backend/src/modules/suppliers/suppliers.routes.ts |
| GET | /api/v1/ping | v1Router | dentvision-backend/src/modules/developer/v1.routes.ts |

## Client paths that match but use another HTTP method

No path/method mismatches were detected.


## Router declarations not reachable from app.ts

These declarations were found in backend source but were not reached by static imports and router mounts from the Express entrypoint. Review before removal; dynamic imports, test harnesses, workers, and alternate entrypoints can be intentional consumers.

No unmounted router candidates were detected.


## Background job source inventory

A file under src/jobs is not automatically an active scheduled job. This table separates source files from jobs statically imported and invoked by the server entrypoint.

| Source file | Status | Static importers |
|---|---|---|
| dentvision-backend/src/jobs/aiApprovalSweeper.ts | STARTED_FROM_SERVER_ENTRYPOINT | dentvision-backend/src/index.ts |
| dentvision-backend/src/jobs/aiEmployeeHeartbeat.ts | IMPORTED_BUT_NOT_STARTED_HERE | dentvision-backend/src/jobs/recallAgent.ts |
| dentvision-backend/src/jobs/biSnapshotCron.ts | STARTED_FROM_SERVER_ENTRYPOINT | dentvision-backend/src/index.ts |
| dentvision-backend/src/jobs/partnerBranchSubscriptionCron.ts | STARTED_FROM_SERVER_ENTRYPOINT | dentvision-backend/src/index.ts |
| dentvision-backend/src/jobs/partnerEconomicsReconciliationCron.ts | STARTED_FROM_SERVER_ENTRYPOINT | dentvision-backend/src/index.ts |
| dentvision-backend/src/jobs/patientConversationOnCall.ts | STARTED_FROM_SERVER_ENTRYPOINT | dentvision-backend/src/index.ts |
| dentvision-backend/src/jobs/paymentReconciliation.ts | STARTED_FROM_SERVER_ENTRYPOINT | dentvision-backend/src/index.ts, dentvision-backend/src/jobs/workflowRetry.ts |
| dentvision-backend/src/jobs/payoutReadinessCron.ts | STARTED_FROM_SERVER_ENTRYPOINT | dentvision-backend/src/index.ts |
| dentvision-backend/src/jobs/recallAgent.ts | STARTED_FROM_SERVER_ENTRYPOINT | dentvision-backend/src/index.ts |
| dentvision-backend/src/jobs/reminderCron.ts | STARTED_FROM_SERVER_ENTRYPOINT | dentvision-backend/src/index.ts, dentvision-backend/src/modules/crm/reminders.routes.ts |
| dentvision-backend/src/jobs/settlementCron.ts | STARTED_FROM_SERVER_ENTRYPOINT | dentvision-backend/src/index.ts |
| dentvision-backend/src/jobs/subscriptionCron.ts | STARTED_FROM_SERVER_ENTRYPOINT | dentvision-backend/src/index.ts, dentvision-backend/src/modules/billing/clinicBilling.routes.ts |
| dentvision-backend/src/jobs/workflowRetry.ts | STARTED_FROM_SERVER_ENTRYPOINT | dentvision-backend/src/index.ts |

## Compiled role keys

- ADMIN
- ASSISTANT
- CASHIER
- DIRECTOR
- DOCTOR
- LAB
- MANAGER
- OWNER
- PATIENT
- PLATFORM_OWNER
- STUDENT
- SUPPORT

ROLE_PERMISSIONS contains compiled role keys and compatibility aliases. It is not a complete runtime IAM or organization-role inventory; SUPERADMIN is handled through a separate wildcard check.

## Analysis boundaries

- Routes are discovered from static app.use mounts and nested router.use calls, resolving relative imports, named exports, default exports, and barrel re-exports.
- HTTP route registrations are read from TypeScript syntax trees, including router.route(path).get(...) registrations. Computed route paths are reported separately.
- Client contracts are extracted from apiRequest/apiRequestOptional/fetch/supplierFetch calls, module-local request wrappers with API BASE prefixes, method-style HTTP clients, and Retrofit HTTP annotations.
- Matching compares HTTP method and normalized path shape; server parameters, client template segments and Retrofit {parameter} segments are treated as wildcards.
- A static call-site match is evidence of a request declaration, not proof that the UI path is reachable or that the request succeeds at runtime.
- No static client match does not mean an endpoint is unused. External consumers must be checked before removal.
- Unmounted router and unreferenced job reports are candidates for manual review, not automatic deletion instructions.


## Analyzer warnings

No parser or nested-router cycle warnings were detected.

Regenerate with: npm run system-map --prefix dentvision-backend
This file is generated; do not edit it manually.
2026-12-27T16:46:20.1515909Z
