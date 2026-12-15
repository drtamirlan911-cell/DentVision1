/**
 * Business Intelligence API — /api/bi/*
 *
 * Three-tier access:
 *   Clinic BI  → bi.clinic  (owner/admin/manager — single clinic data)
 *   Network BI → bi.network (superadmin only — multi-clinic aggregation)
 *   Platform BI → bi.platform (superadmin only — full dashboard + partner ROI)
 */

import { Router } from 'express';
import { authenticate } from '../../middleware/auth.js';
import { requireBiDashboardAccess, requirePermission } from '../../middleware/rbac.js';
import { loadClinicAccess, blockClinicWrites } from '../../middleware/planGate.js';
import {
  getMRR,
  getChurn,
  getLTV,
  getCAC,
  getUnitEconomics,
  getCashFlow,
  getScenarios,
  getPartnerROI,
  getBIDashboard,
  getClinicBI,
  getNetworkBI,
  cfoChat,
  getIinCoverage,
} from './bi.service.js';
import prisma from '../../lib/prisma.js';
import { serializeBigInt } from '../../lib/money.js';
import { canonicalPartnerEconomicsRules, getPartnerEconomicsTransparency, PARTNER_VERTICALS, type PartnerVertical } from '../finance/partner-economics.service.js';
import type { AuthRequest, ApiResponse } from '../../types/index.js';

export const biRouter = Router();
biRouter.use(authenticate);
biRouter.use(loadClinicAccess);
biRouter.use(blockClinicWrites);

// ═══════════════════════════════════════════════════════════════
// CLINIC / PLATFORM BI — dual-mode
// owner/admin/manager → clinic-level dashboard (bi.clinic)
// superadmin → full platform dashboard
// ═══════════════════════════════════════════════════════════════

biRouter.get('/dashboard', requireBiDashboardAccess, async (req: AuthRequest, res) => {
  try {
    const isPlatformAggregate = ['SUPERADMIN', 'PLATFORM_OWNER'].includes(String(req.user?.role || ''));
    const clinicId = isPlatformAggregate ? undefined : req.user?.clinicId;
    const data = await getBIDashboard(clinicId);
    return res.json({ ok: true, data } satisfies ApiResponse);
  } catch (error) {
    console.error('[bi/dashboard]', error);
    return res.status(500).json({ ok: false, error: 'Ошибка загрузки BI дашборда' } satisfies ApiResponse);
  }
});

biRouter.get('/mrr', requirePermission('bi.platform'), async (_req: AuthRequest, res) => {
  try {
    const data = await getMRR();
    return res.json({ ok: true, data } satisfies ApiResponse);
  } catch (error) {
    console.error('[bi/mrr]', error);
    return res.status(500).json({ ok: false, error: 'Ошибка MRR' } satisfies ApiResponse);
  }
});

biRouter.get('/churn', requirePermission('bi.platform'), async (req: AuthRequest, res) => {
  try {
    const months = Math.min(Math.max(parseInt(String(req.query.months || '1'), 10) || 1, 1), 12);
    const data = await getChurn(months);
    return res.json({ ok: true, data } satisfies ApiResponse);
  } catch (error) {
    console.error('[bi/churn]', error);
    return res.status(500).json({ ok: false, error: 'Ошибка churn' } satisfies ApiResponse);
  }
});

biRouter.get('/ltv', requirePermission('bi.platform'), async (_req: AuthRequest, res) => {
  try {
    const data = await getLTV();
    return res.json({ ok: true, data } satisfies ApiResponse);
  } catch (error) {
    console.error('[bi/ltv]', error);
    return res.status(500).json({ ok: false, error: 'Ошибка LTV' } satisfies ApiResponse);
  }
});

biRouter.get('/cac', requirePermission('bi.platform'), async (_req: AuthRequest, res) => {
  try {
    const data = await getCAC();
    return res.json({ ok: true, data } satisfies ApiResponse);
  } catch (error) {
    console.error('[bi/cac]', error);
    return res.status(500).json({ ok: false, error: 'Ошибка CAC' } satisfies ApiResponse);
  }
});

biRouter.get('/unit-economics', requirePermission('bi.platform'), async (_req: AuthRequest, res) => {
  try {
    const data = await getUnitEconomics();
    return res.json({ ok: true, data } satisfies ApiResponse);
  } catch (error) {
    console.error('[bi/unit-economics]', error);
    return res.status(500).json({ ok: false, error: 'Ошибка unit economics' } satisfies ApiResponse);
  }
});

biRouter.get('/cashflow', requirePermission('bi.platform'), async (_req: AuthRequest, res) => {
  try {
    const data = await getCashFlow();
    return res.json({ ok: true, data } satisfies ApiResponse);
  } catch (error) {
    console.error('[bi/cashflow]', error);
    return res.status(500).json({ ok: false, error: 'Ошибка cash flow' } satisfies ApiResponse);
  }
});

biRouter.get('/scenarios', requirePermission('bi.platform'), async (_req: AuthRequest, res) => {
  try {
    const data = await getScenarios();
    return res.json({ ok: true, data } satisfies ApiResponse);
  } catch (error) {
    console.error('[bi/scenarios]', error);
    return res.status(500).json({ ok: false, error: 'Ошибка сценариев' } satisfies ApiResponse);
  }
});

biRouter.get('/partner-roi', requirePermission('bi.platform'), async (_req: AuthRequest, res) => {
  try {
    const data = await getPartnerROI();
    return res.json({ ok: true, data } satisfies ApiResponse);
  } catch (error) {
    console.error('[bi/partner-roi]', error);
    return res.status(500).json({ ok: false, error: 'Ошибка partner ROI' } satisfies ApiResponse);
  }
});

// Canonical partner-economics ledger: immutable snapshots only. Historical
// transactions are never recalculated with today's rules.
biRouter.get('/partner-economics', requirePermission('bi.platform'), async (req: AuthRequest, res) => {
  try {
    const now = new Date();
    const defaultFrom = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
    const parseDate = (value: unknown, fallback: Date) => {
      if (typeof value !== 'string' || !value) return fallback;
      const parsed = new Date(value);
      return Number.isNaN(parsed.getTime()) ? fallback : parsed;
    };
    const from = parseDate(req.query.from, defaultFrom);
    const to = parseDate(req.query.to, now);
    const requestedVertical = typeof req.query.vertical === 'string' ? req.query.vertical : undefined;
    const vertical = requestedVertical && Object.values(PARTNER_VERTICALS).includes(requestedVertical as PartnerVertical)
      ? requestedVertical as PartnerVertical
      : undefined;

    const rows = await prisma.transaction.findMany({
      where: {
        type: 'partner_economics',
        createdAt: { gte: from, lte: to },
        ...(vertical ? { refType: vertical } : {}),
      },
      select: { id: true, amount: true, currency: true, refType: true, refId: true, status: true, meta: true, createdAt: true },
      orderBy: { createdAt: 'desc' },
    });

    const sumMeta = (items: typeof rows, field: string) => items.reduce((sum, row) => {
      const meta = (row.meta || {}) as Record<string, unknown>;
      try { return sum + BigInt(String(meta[field] ?? '0')); } catch { return sum; }
    }, 0n);

    const byVertical = Object.values(PARTNER_VERTICALS)
      .map((name) => {
        const scoped = rows.filter((row) => row.refType === name);
        const grossMinor = scoped.reduce((sum, row) => sum + row.amount, 0n);
        const commissionMinor = sumMeta(scoped, 'commissionMinor');
        const contributionMarginMinor = sumMeta(scoped, 'contributionMarginMinor');
        const takeRateBps = grossMinor === 0n ? 0 : Number((commissionMinor * 10_000n) / grossMinor);
        const marginBps = grossMinor === 0n ? 0 : Number((contributionMarginMinor * 10_000n) / grossMinor);
        const lossCount = scoped.filter((row) => ((row.meta || {}) as Record<string, unknown>).status === 'LOSS').length;
        const lowMarginCount = scoped.filter((row) => ((row.meta || {}) as Record<string, unknown>).status === 'LOW_MARGIN').length;
        const status = lossCount > 0 || contributionMarginMinor < 0n
          ? 'LOSS'
          : lowMarginCount > 0 || contributionMarginMinor === 0n ? 'LOW_MARGIN' : 'HEALTHY';
        return { vertical: name, operations: scoped.length, grossMinor, commissionMinor, contributionMarginMinor, takeRateBps, marginBps, lossCount, lowMarginCount, status };
      })
      .filter((item) => !vertical || item.vertical === vertical);

    const transparency = await getPartnerEconomicsTransparency({
      from,
      to,
      vertical,
    });
    const grossMinor = rows.reduce((sum, row) => sum + row.amount, 0n);
    const commissionMinor = sumMeta(rows, 'commissionMinor');
    const contributionMarginMinor = sumMeta(rows, 'contributionMarginMinor');

    return res.json({ ok: true, data: serializeBigInt({
      period: { from: from.toISOString(), to: to.toISOString() },
      totals: {
        operations: rows.length,
        grossMinor,
        commissionMinor,
        contributionMarginMinor,
        takeRateBps: grossMinor === 0n ? 0 : Number((commissionMinor * 10_000n) / grossMinor),
        marginBps: grossMinor === 0n ? 0 : Number((contributionMarginMinor * 10_000n) / grossMinor),
      },
      byVertical,
      partnerRows: transparency.rows,
      discrepancies: transparency.discrepancies,
      rules: canonicalPartnerEconomicsRules(),
    }) } satisfies ApiResponse);
  } catch (error) {
    console.error('[bi/partner-economics]', error);
    return res.status(500).json({ ok: false, error: 'Ошибка partner economics' } satisfies ApiResponse);
  }
});

// ═══════════════════════════════════════════════════════════════
// NETWORK BI — superadmin only (multi-clinic aggregation)
// ═══════════════════════════════════════════════════════════════

biRouter.get('/iin-coverage', requirePermission('bi.platform'), async (_req: AuthRequest, res) => {
  try {
    return res.json({ ok: true, data: await getIinCoverage() } satisfies ApiResponse);
  } catch (error) {
    console.error('[BI] iin-coverage', error);
    return res.status(500).json({ ok: false, error: 'Не удалось посчитать покрытие ИИН' } satisfies ApiResponse);
  }
});

biRouter.get('/network', requirePermission('bi.network'), async (_req: AuthRequest, res) => {
  try {
    const data = await getNetworkBI();
    return res.json({ ok: true, data } satisfies ApiResponse);
  } catch (error) {
    console.error('[bi/network]', error);
    return res.status(500).json({ ok: false, error: 'Ошибка network BI' } satisfies ApiResponse);
  }
});

// ═══════════════════════════════════════════════════════════════
// CLINIC BI — owner/admin/manager (single clinic data)
// ═══════════════════════════════════════════════════════════════

biRouter.get('/clinic', requirePermission('bi.clinic'), async (req: AuthRequest, res) => {
  try {
    const clinicId = req.user?.clinicId;
    if (!clinicId) {
      return res.status(400).json({ ok: false, error: 'Нет активной клиники' } satisfies ApiResponse);
    }
    const data = await getClinicBI(clinicId);
    return res.json({ ok: true, data } satisfies ApiResponse);
  } catch (error) {
    console.error('[bi/clinic]', error);
    return res.status(500).json({ ok: false, error: 'Ошибка clinic BI' } satisfies ApiResponse);
  }
});

biRouter.get('/clinic/:clinicId', requirePermission('bi.clinic'), async (req: AuthRequest, res) => {
  try {
    const clinicId = String(req.params.clinicId);
    const isSuper = req.user?.role === 'SUPERADMIN';
    // Tenant isolation: a non-superadmin may only access their own clinic's BI.
    if (!isSuper && clinicId !== req.user?.clinicId) {
      return res.status(403).json({ ok: false, error: 'Forbidden' } satisfies ApiResponse);
    }
    const data = await getClinicBI(clinicId);
    return res.json({ ok: true, data } satisfies ApiResponse);
  } catch (error) {
    console.error('[bi/clinic/:id]', error);
    return res.status(500).json({ ok: false, error: 'Ошибка clinic BI' } satisfies ApiResponse);
  }
});

// ═══════════════════════════════════════════════════════════════
// SNAPSHOT HISTORY — daily persisted numbers (jobs/biSnapshotCron.ts),
// as opposed to every route above which recomputes live on each request.
// ═══════════════════════════════════════════════════════════════

biRouter.get('/saas-metrics/history', requirePermission('bi.platform'), async (req: AuthRequest, res) => {
  try {
    const limit = Math.min(Math.max(parseInt(String(req.query.limit || '90'), 10) || 90, 1), 365);
    const rows = await prisma.saaSMetrics.findMany({
      where: { tenantId: 'platform' },
      orderBy: { date: 'desc' },
      take: limit,
    });
    return res.json({ ok: true, data: serializeBigInt(rows) } satisfies ApiResponse);
  } catch (error) {
    console.error('[bi/saas-metrics/history]', error);
    return res.status(500).json({ ok: false, error: 'Ошибка истории SaaS-метрик' } satisfies ApiResponse);
  }
});

biRouter.get('/customer-metrics/:clinicId/history', requirePermission('bi.clinic'), async (req: AuthRequest, res) => {
  try {
    const clinicId = String(req.params.clinicId);
    const isSuper = req.user?.role === 'SUPERADMIN';
    // Same tenant isolation as GET /clinic/:clinicId above: a non-superadmin
    // may only read their own clinic's history.
    if (!isSuper && clinicId !== req.user?.clinicId) {
      return res.status(403).json({ ok: false, error: 'Forbidden' } satisfies ApiResponse);
    }
    const limit = Math.min(Math.max(parseInt(String(req.query.limit || '24'), 10) || 24, 1), 120);
    const rows = await prisma.customerMetrics.findMany({
      where: { clinicId },
      orderBy: { createdAt: 'desc' },
      take: limit,
    });
    return res.json({ ok: true, data: serializeBigInt(rows) } satisfies ApiResponse);
  } catch (error) {
    console.error('[bi/customer-metrics/:clinicId/history]', error);
    return res.status(500).json({ ok: false, error: 'Ошибка истории по клинике' } satisfies ApiResponse);
  }
});

biRouter.get('/snapshots', requirePermission('bi.platform'), async (req: AuthRequest, res) => {
  try {
    const scopeType = req.query.scopeType ? String(req.query.scopeType) : 'PLATFORM';
    const limit = Math.min(Math.max(parseInt(String(req.query.limit || '30'), 10) || 30, 1), 200);
    const rows = await prisma.bISnapshot.findMany({
      where: { scopeType },
      orderBy: { createdAt: 'desc' },
      take: limit,
    });
    return res.json({ ok: true, data: rows } satisfies ApiResponse);
  } catch (error) {
    console.error('[bi/snapshots]', error);
    return res.status(500).json({ ok: false, error: 'Ошибка истории снапшотов' } satisfies ApiResponse);
  }
});

// ═══════════════════════════════════════════════════════════════
// AI CFO CHAT — available to all BI-authorized users
// ═══════════════════════════════════════════════════════════════

biRouter.post('/cfo/chat', requirePermission('bi.clinic'), async (req: AuthRequest, res) => {
  try {
    const { question } = req.body;
    if (!question || typeof question !== 'string') {
      return res.status(400).json({ ok: false, error: 'Вопрос обязателен' } satisfies ApiResponse);
    }
    const clinicId = req.user?.clinicId || undefined;
    const reply = await cfoChat(question, clinicId);
    return res.json({ ok: true, data: { reply } } satisfies ApiResponse);
  } catch (error) {
    console.error('[bi/cfo/chat]', error);
    return res.status(500).json({ ok: false, error: 'Ошибка AI CFO' } satisfies ApiResponse);
  }
});

export default biRouter;
