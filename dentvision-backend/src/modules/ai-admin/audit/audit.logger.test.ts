import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { writeAuditLog } = vi.hoisted(() => ({ writeAuditLog: vi.fn() }));
vi.mock('../../compliance/audit.service.js', () => ({
  writeAuditLog,
}));

import { logAudit } from './audit.logger.js';

beforeEach(() => {
  vi.clearAllMocks();
  writeAuditLog.mockResolvedValue(undefined);
});

describe('AI Admin audit minimization', () => {
  it('stores operational metadata without duplicating patient conversation text', async () => {
    const userMessage = 'Ivan Petrov reports private diagnosis alpha';
    const assistantMessage = 'Your private treatment result is ready';

    await logAudit({
      sessionId: 'session-1',
      clinicId: 'clinic-1',
      userMessage,
      assistantMessage,
      toolsCalled: ['get_patient'],
      tokensUsed: 42,
      latencyMs: 120,
      escalated: false,
    });

    const audit = writeAuditLog.mock.calls[0][0];
    const details = audit.details;
    expect(audit.clinicId).toBe('clinic-1');
    expect(audit.entity).toBe('ai_admin_session');
    expect(details.userMessagePresent).toBe(true);
    expect(details.assistantResponsePresent).toBe(true);
    expect(details.toolsCalled).toEqual(['get_patient']);
    expect(JSON.stringify(details)).not.toContain('Ivan Petrov');
    expect(JSON.stringify(details)).not.toContain('private diagnosis alpha');
    expect(JSON.stringify(details)).not.toContain('treatment result');
  });

  it('does not emit raw ORM error details into operational logs', async () => {
    const sensitiveDetail = 'patient=Test Person diagnosis=private marker';
    writeAuditLog.mockRejectedValueOnce(new Error(sensitiveDetail));
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      await logAudit({
        sessionId: 'session-1',
        clinicId: 'clinic-1',
        userMessage: 'message',
        assistantMessage: 'response',
        toolsCalled: [],
        tokensUsed: 0,
        latencyMs: 10,
        escalated: false,
      });
      expect(log).toHaveBeenCalledWith('[audit] Failed to log AI admin event');
      expect(JSON.stringify(log.mock.calls)).not.toContain(sensitiveDetail);
    } finally {
      log.mockRestore();
    }
  });
});
