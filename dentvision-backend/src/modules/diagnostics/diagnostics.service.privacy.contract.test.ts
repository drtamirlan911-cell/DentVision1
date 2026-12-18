import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const source = readFileSync(
  resolve(process.cwd(), 'dentvision-backend/src/modules/diagnostics/diagnostics.service.ts'),
  'utf8',
);

describe('diagnostics durable notification and audit PHI contract', () => {
  it('does not interpolate patient names or study types into persisted notification messages', () => {
    const messageLines = source.split(/\r?\n/).filter((line) => /\bmessage\s*:|\bconst message\s*=/.test(line));
    expect(messageLines.join('\n')).not.toMatch(/\bpatientName\b|\bstudyType\b/);
  });

  it('does not copy patient names, study types, file names or free-text reasons into audit metadata', () => {
    const auditDetailLines = source.split(/\r?\n/).filter((line) => /\bdetails\s*:/.test(line));
    expect(auditDetailLines.join('\n')).not.toMatch(/\bpatientName\b|\bstudyType\b|\bfileName\b|\breason\b/);
  });

  it('does not publish patient names or study types in diagnostic domain events', () => {
    const publishLines = source.split(/\r?\n/).filter((line) => /^\s*publish\(/.test(line));
    expect(publishLines.join('\n')).not.toMatch(/\bpatientName\b|\bstudyType\b/);
  });
});


const publicBookingSource = readFileSync(
  resolve(process.cwd(), 'dentvision-backend/src/modules/public/publicDiagnosticsBooking.routes.ts'),
  'utf8',
);

describe('public diagnostic booking event and notification PHI contract', () => {
  it('publishes only opaque booking references and lifecycle status', () => {
    const eventPayloads = [...publicBookingSource.matchAll(
      /await emit\('diagnostics\.booking\.(?:created|status_changed)',\s*\{([\s\S]*?)\}\);/g,
    )].map((match) => match[1]);

    expect(eventPayloads).toHaveLength(3);
    for (const payload of eventPayloads) {
      expect(payload).toMatch(/\bbookingId\s*:/);
      expect(payload).not.toMatch(/\b(?:patientName|patientPhone|studyId|date|time|notes)\s*:/);
    }
  });

  it('keeps persisted staff notification bodies generic', () => {
    const notificationCalls = [...publicBookingSource.matchAll(
      /await notifyCenterStaff\([\s\S]*?\);/g,
    )].map((match) => match[0]);

    expect(notificationCalls).toHaveLength(3);
    expect(notificationCalls.join('\n')).not.toMatch(
      /\bpatientName\b|\bpatientPhone\b|\bstudyId\b|\bstudy\.name\b|updated\.date/,
    );
  });
});


describe('diagnostics dashboard active branch filter', () => {
  it('applies an explicit branch allow-list to totals, status counts, overdue and recent referrals', () => {
    const start = source.indexOf('export async function getDashboardStats');
    const end = source.indexOf('// ─── Results ───', start);
    const dashboard = source.slice(start, end);
    expect(dashboard).toContain('branchIds?: string[]');
    expect(dashboard).toContain('referralIds?: string[]');
    expect(dashboard).toContain('if (branchIds !== undefined) where.branchId = { in: branchIds }');
    expect(dashboard).toContain('if (referralIds !== undefined) where.id = { in: referralIds }');
    expect(dashboard.match(/prisma\.referral\.count\(\{ where/g) || []).toHaveLength(5);
    expect(dashboard).toContain('prisma.referral.count({ where })');
    expect(dashboard).toContain('prisma.referral.findMany({ where, include: referralInclude');
  });

  it('keeps an empty branch list as deny-all instead of omitting the filter', () => {
    const dashboard = source.slice(
      source.indexOf('export async function getDashboardStats'),
      source.indexOf('// ─── Results ───', source.indexOf('export async function getDashboardStats')),
    );
    expect(dashboard).toContain('if (branchIds !== undefined) where.branchId = { in: branchIds }');
  });
});

describe('diagnostic center referral list branch scope', () => {
  it('applies the branch referral allow-list to both records and total count', () => {
    const start = source.indexOf('export async function listReferrals');
    const end = source.indexOf('export async function getReferral', start);
    const list = source.slice(start, end);
    expect(list).toContain('referralIds?: string[]');
    expect(list).toContain('if (opts.referralIds !== undefined) where.id = { in: opts.referralIds };');
    expect(list).toContain('prisma.referral.findMany({ where');
    expect(list).toContain('prisma.referral.count({ where');
  });
});

describe('diagnostic booking finance summary access contract', () => {
  it('aggregates completed refunds only for users with effective billing permission', () => {
    const inbox = publicBookingSource.slice(
      publicBookingSource.indexOf('const paymentRows = bookings.length'),
      publicBookingSource.indexOf('const canReadClinicalResult'),
    );

    expect(inbox).toMatch(/const refundRows = canManageBilling && paymentRows\.length > 0/);
    expect(inbox).toContain("type: 'refund'");
    expect(inbox).toContain("status: 'completed'");
    expect(inbox).toContain("refType: 'payment'");
    expect(inbox).toContain('refundedMinor: refundedMinor.toString()');
    expect(inbox).toContain('remainingMinor: (payment.amount - refundedMinor).toString()');
    expect(inbox).toContain('...(canManageBilling ?');
    expect(inbox).toContain(': {}),');
  });
});
