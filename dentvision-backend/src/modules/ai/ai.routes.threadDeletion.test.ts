import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const routeSource = readFileSync(
  resolve(process.cwd(), 'dentvision-backend/src/modules/ai/ai.routes.ts'),
  'utf8',
);
const lifecycleSource = readFileSync(
  resolve(process.cwd(), 'dentvision-backend/src/modules/ai/lib/threadLifecycle.ts'),
  'utf8',
);
const deleteStart = routeSource.indexOf("aiRouter.delete('/threads/:threadId'");
const deleteEnd = routeSource.indexOf("\naiRouter.post('/threads/new'", deleteStart);
const deleteRoute = routeSource.slice(deleteStart, deleteEnd);

describe('AI saved-thread deletion privacy boundary', () => {
  it('requires authentication and validates the requested thread identifier', () => {
    expect(deleteStart).toBeGreaterThanOrEqual(0);
    expect(deleteRoute).toContain("aiRouter.delete('/threads/:threadId', authenticate");
    expect(deleteRoute).toContain('threadId.length < 8');
    expect(deleteRoute).toContain('threadId.length > 128');
  });

  it('binds deletion to the authenticated user and active workspace, not a client-supplied scope', () => {
    expect(deleteRoute).toContain('userId: req.user!.id');
    expect(deleteRoute).toContain('clinicId: aiSessionScope(req)');
    expect(deleteRoute).not.toContain('req.body.userId');
    expect(deleteRoute).not.toContain('req.body.clinicId');
  });

  it('uses the atomic delete-and-replace lifecycle and returns 404 for foreign or missing threads', () => {
    expect(deleteRoute).toContain('deleteAiThreadAndCreateNext(prisma');
    expect(deleteRoute).toContain('nextSessionId: crypto.randomUUID()');
    expect(deleteRoute).toContain('if (!nextSessionId)');
    expect(deleteRoute).toContain('res.status(404)');
    expect(lifecycleSource).toContain('return db.$transaction(async (tx) =>');
    expect(lifecycleSource).toContain('where: { id: input.threadId, userId: input.userId, clinicId: input.clinicId }');
    expect(lifecycleSource).toContain('if (deleted.count !== 1) return null');
    expect(lifecycleSource).toContain('await tx.aISession.create(');
  });

  it('does not log thread content or the raw database error during deletion', () => {
    expect(deleteRoute).toContain("console.error('[AI] thread deletion failed')");
    expect(deleteRoute).not.toContain('console.error(error');
    expect(deleteRoute).not.toContain('console.error(error.message');
    expect(deleteRoute).not.toContain('req.body');
  });
});
