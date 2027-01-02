import { describe, expect, it } from 'vitest';
import {
  createLivenessReport,
  createReadinessReport,
} from './serviceHealth.js';

describe('service health contract', () => {
  it('returns HTTP 200 readiness when PostgreSQL responds', () => {
    const report = createReadinessReport(
      { status: 'ok', latencyMs: 7 },
      '2026-12-24T00:00:00.000Z',
    );

    expect(report).toEqual({
      statusCode: 200,
      body: {
        ok: true,
        service: 'dentvision-backend',
        version: '2.0.0',
        timestamp: '2026-12-24T00:00:00.000Z',
        checks: { database: { status: 'ok', latencyMs: 7 } },
      },
    });
  });

  it('returns HTTP 503 readiness when PostgreSQL is unavailable', () => {
    const report = createReadinessReport(
      { status: 'error', latencyMs: 12 },
      '2026-12-24T00:00:00.000Z',
    );

    expect(report.statusCode).toBe(503);
    expect(report.body.ok).toBe(false);
    expect(report.body.checks.database.status).toBe('error');
    expect(JSON.stringify(report.body)).not.toMatch(/password|credential|database_url|stack|query/i);
  });

  it('keeps liveness independent of database readiness', () => {
    expect(createLivenessReport('2026-12-24T00:00:00.000Z')).toEqual({
      ok: true,
      service: 'dentvision-backend',
      version: '2.0.0',
      timestamp: '2026-12-24T00:00:00.000Z',
    });
  });
});
