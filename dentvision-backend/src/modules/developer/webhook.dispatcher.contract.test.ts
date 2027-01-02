import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const root = process.cwd();
const startup = readFileSync(resolve(root, 'dentvision-backend/src/index.ts'), 'utf8');
const dispatcher = readFileSync(resolve(root, 'dentvision-backend/src/modules/developer/webhook.dispatcher.ts'), 'utf8');
const developerRoutes = readFileSync(resolve(root, 'dentvision-backend/src/modules/developer/developer.routes.ts'), 'utf8');

describe('developer webhook dispatcher startup contract', () => {
  it('registers webhook listeners before the server and background event sources start', () => {
    expect(startup).toContain("import { registerWebhookDispatcher } from './modules/developer/webhook.dispatcher.js'");
    const appLoad = startup.indexOf("const app = (await import('./app.js')).default;");
    const registration = startup.indexOf('registerWebhookDispatcher();');
    const orchestratorStart = startup.indexOf('const orchestrator = getEventOrchestrator');
    const listenerStart = startup.indexOf('app.listen(');
    expect(appLoad).toBeGreaterThanOrEqual(0);
    expect(registration).toBeGreaterThan(appLoad);
    expect(registration).toBeLessThan(orchestratorStart);
    expect(registration).toBeLessThan(listenerStart);
    expect(startup.match(/registerWebhookDispatcher\(\)/g) || []).toHaveLength(1);
  });

  it('connects persisted Developer API webhooks to signed domain-event deliveries', () => {
    expect(developerRoutes).toContain("developerRouter.post('/webhooks'");
    expect(developerRoutes).toContain('prisma.webhook.create');
    expect(dispatcher).toContain('if (registered) return;');
    expect(dispatcher).toContain("createHmac('sha256', secret)");
    expect(dispatcher).toContain("'X-DentVision-Signature': signature");
    expect(dispatcher).toContain('subscribe(event as DomainEventName');
    expect(dispatcher).toContain("'patient.created'");
    expect(dispatcher).toContain("'appointment.created'");
  });
});
