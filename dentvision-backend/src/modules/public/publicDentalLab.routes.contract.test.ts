import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const routes = readFileSync(resolve(process.cwd(), 'dentvision-backend/src/modules/public/publicDentalLab.routes.ts'), 'utf8');
const platform = readFileSync(resolve(process.cwd(), 'dentvision-backend/src/modules/lab/labPlatform.routes.ts'), 'utf8');
const migration = readFileSync(resolve(process.cwd(), 'dentvision-backend/prisma/migrations/20261213030000_dental_lab_b2b_inquiries/migration.sql'), 'utf8');

describe('public dental-lab B2B acquisition contract', () => {
  it('publishes only verified, active and legally ready dental laboratories', () => {
    expect(routes).toContain("publicDentalLabRouter.get('/dental-labs/discover'");
    expect(routes).toContain('isPublishedDentalLabSettings(organization.settings)');
    expect(routes).toContain("where: { id: labId, active: true }");
    expect(routes).toContain("where: { id: parsed.serviceId, labId, active: true }");
  });
  it('captures external-practice enquiries without creating clinic or patient records', () => {
    const start = routes.indexOf("publicDentalLabRouter.post('/dental-labs/:labId/quote-requests'");
    const create = routes.slice(start);
    expect(create).toContain("source: 'DIRECT_B2B'");
    expect(create).toContain('privacyNoticeAcceptedAt');
    expect(create).toContain('dentalLabBusinessCustomer.upsert');
    expect(create).toContain('quoteAccessTokenHash: quoteCredential.accessTokenHash');
    expect(create).toContain('quoteAccessToken: quoteCredential.accessToken');
    expect(create).not.toContain('clinicId');
    expect(create).not.toContain('patientId');
    expect(create).not.toContain('patientName');
    expect(create).not.toContain('INSERT INTO "lab_orders"');
    expect(create).toContain('branchResolution.branchId');
  });
  it('supports credentialed quote status and acceptance without URL secrets', () => {
    expect(routes).toContain("publicDentalLabRouter.post('/dental-labs/inquiries/:id/status'");
    expect(routes).toContain("publicDentalLabRouter.post('/dental-labs/inquiries/:id/accept'");
    expect(routes).toContain('verifyDentalLabQuoteAccessCredential(accessToken, inquiry.quoteAccessTokenHash)');
    expect(routes).toContain('tx.dentalLabDirectOrder.create');
    expect(routes).toContain('tx.dentalLabDirectOrderEvent.create');
    expect(routes).toContain("paymentStatus: 'unpaid'");
    expect(routes).toContain('where: { inquiryId: inquiry.id }');
  });
  it('keeps contact and work details out of notifications and event payloads', () => {
    expect(routes).toContain("emit('dentalLab.inquiry.created'");
    expect(routes).not.toContain('patientPhone');
    expect(routes).not.toContain('patientIin');
    const eventStart = routes.indexOf("emit('dentalLab.inquiry.created'");
    const eventEnd = routes.indexOf('});', eventStart);
    expect(routes.slice(eventStart, eventEnd)).not.toContain('contactPhone');
    expect(routes.slice(eventStart, eventEnd)).not.toContain('specification');
  });
  it('provides a separate authenticated partner inbox and branch-aware scope', () => {
    expect(platform).toContain("labPlatformRouter.get('/inquiries'");
    expect(platform).toContain("labPlatformRouter.patch('/inquiries/:id'");
    expect(platform).toContain("labPlatformRouter.get('/direct-orders'");
    expect(platform).toContain("labPlatformRouter.patch('/direct-orders/:id/status'");
    expect(platform).toContain("labPlatformRouter.patch('/direct-orders/:id/technician'");
    expect(platform).toContain('resolveDentalLabDirectOrderReadScope');
    expect(platform).toContain('isLabManagerRole(membership.role)');
    expect(platform).toContain('branchIds');
    expect(platform).toContain('FOR UPDATE');
    expect(platform).toContain('DENTAL_LAB_INQUIRY_UPDATED');
  });
  it('emails quote credentials and accepted-order confirmation when the practice supplied an email', () => {
    expect(routes).toContain("import { sendEmail } from '../../services/email.js'");
    expect(routes).toContain('buildDentalLabQuoteAccessEmail');
    expect(routes).toContain("await sendEmail({ to: parsed.contactEmail, ...message })");
    expect(routes).toContain('accessEmailSent');
    expect(routes).toContain('buildDentalLabOrderAcceptedEmail');
    expect(routes).toContain('contactEmailSnapshot');
    expect(routes).toContain('await sendEmail({ to: customerEmail, ...message })');
  });
  it('uses an additive B2B table with no clinic or patient foreign keys', () => {
    expect(migration).toContain('CREATE TABLE "dental_lab_inquiries"');
    expect(migration).toContain('"labId"');
    expect(migration).toContain('"practiceName"');
    expect(migration).toContain('"privacyNoticeAcceptedAt"');
    expect(migration).not.toContain('"clinicId"');
    expect(migration).not.toContain('REFERENCES "clinics"');
    expect(migration).not.toContain('REFERENCES "patients"');
  });
});