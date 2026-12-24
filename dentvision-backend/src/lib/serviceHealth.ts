export type DatabaseHealthCheck = {
  status: 'ok' | 'error';
  latencyMs?: number;
};

export type ReadinessReport = {
  statusCode: 200 | 503;
  body: {
    ok: boolean;
    service: 'dentvision-backend';
    version: '2.0.0';
    timestamp: string;
    checks: {
      database: DatabaseHealthCheck;
    };
  };
};

export function createReadinessReport(
  database: DatabaseHealthCheck,
  timestamp = new Date().toISOString(),
): ReadinessReport {
  const ok = database.status === 'ok';
  const statusCode: 200 | 503 = ok ? 200 : 503;

  return {
    statusCode,
    body: {
      ok,
      service: 'dentvision-backend',
      version: '2.0.0',
      timestamp,
      checks: { database },
    },
  };
}

export function createLivenessReport(timestamp = new Date().toISOString()) {
  return {
    ok: true as const,
    service: 'dentvision-backend' as const,
    version: '2.0.0' as const,
    timestamp,
  };
}
