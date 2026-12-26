import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const routes = readFileSync(
  resolve(process.cwd(), 'dentvision-backend/src/modules/lab/labPlatform.routes.ts'),
  'utf8',
);

function routeBetween(startMarker: string, endMarker: string): string {
  const start = routes.indexOf(startMarker);
  if (start < 0) throw new Error(`Route not found: ${startMarker}`);
  const end = endMarker ? routes.indexOf(endMarker, start + startMarker.length) : routes.length;
  if (end < 0) throw new Error(`Route end not found: ${endMarker}`);
  return routes.slice(start, end);
}

describe('Dental laboratory independent workspace IAM contract', () => {
  it('separates service catalogue visibility from service catalogue writes', () => {
    const read = routeBetween("labPlatformRouter.get('/services'", "labPlatformRouter.post('/services'");
    const create = routeBetween("labPlatformRouter.post('/services'", "labPlatformRouter.patch('/services/:id'");
    const update = routeBetween("labPlatformRouter.patch('/services/:id'", "labPlatformRouter.get('/materials'");
    expect(read).toContain("hasLabPermission(membership, 'lab.read')");
    expect(create).toContain("hasLabPermission(membership, 'lab.write')");
    expect(update).toContain("hasLabPermission(membership, 'lab.write')");
  });

  it('requires lab.read for material catalogues and hides acquisition cost without billing.read', () => {
    const read = routeBetween("labPlatformRouter.get('/materials'", "labPlatformRouter.post('/materials'");
    const history = routeBetween("labPlatformRouter.get('/orders/:id/material-consumptions'", "labPlatformRouter.post('/orders/:id/material-consumptions'");
    expect(read).toContain("hasLabPermission(membership, 'lab.read')");
    expect(read).toContain("hasLabPermission(membership, 'billing.read')");
    expect(read).toContain('unitCostMinor: lot.unitCostMinor.toString()');
    expect(read).toContain('...(canReadMaterialCosts ?');
    expect(history).toContain("hasLabPermission(membership, 'lab.read')");
    expect(history).toContain("hasLabPermission(membership, 'billing.read')");
    expect(history).toContain('unitCostMinorSnapshot:');
    expect(history).toContain('...(canReadMaterialCosts ?');
  });

  it('requires lab.write for stock mutation, consumption, and reversal', () => {
    for (const [start, end] of [
      ["labPlatformRouter.post('/materials'", "labPlatformRouter.post('/materials/:id/lots'"],
      ["labPlatformRouter.post('/materials/:id/lots'", "labPlatformRouter.get('/orders/:id/material-consumptions'"],
      ["labPlatformRouter.post('/orders/:id/material-consumptions'", "labPlatformRouter.post('/orders/:id/material-consumptions/:consumptionId/reversal'"],
      ["labPlatformRouter.post('/orders/:id/material-consumptions/:consumptionId/reversal'", "labPlatformRouter.get('/dashboard'"],
    ]) {
      expect(routeBetween(start, end)).toContain("hasLabPermission(membership, 'lab.write')");
    }
  });

  it('does not let billing-only users inherit the production dashboard or order queue', () => {
    const dashboard = routeBetween("labPlatformRouter.get('/dashboard'", "labPlatformRouter.get('/finance'");
    const orders = routeBetween("labPlatformRouter.get('/orders'", "labPlatformRouter.get('/orders/:id/lifecycle'");
    const lifecycle = routeBetween("labPlatformRouter.get('/orders/:id/lifecycle'", "labPlatformRouter.patch('/orders/:id/status'");
    expect(dashboard).toContain("hasLabPermission(membership, 'lab.read')");
    expect(dashboard).toContain("hasLabPermission(membership, 'billing.read')");
    expect(dashboard).toContain('if (!canReadOperations)');
    expect(orders).toContain("hasLabPermission(membership, 'lab.read')");
    expect(lifecycle).toContain("hasLabPermission(membership, 'lab.read')");
  });

  it('redacts direct B2B finance fields when billing.read is denied even to a manager role', () => {
    const directOrders = routeBetween("labPlatformRouter.get('/direct-orders'", "labPlatformRouter.patch('/direct-orders/:id/status'");
    expect(directOrders).toContain("hasLabPermission(membership, 'billing.read')");
    expect(directOrders).toContain('canReadDirectOrderFinance');
    expect(directOrders).toContain('projectDentalLabDirectOrderCommercialFields(order, membership.role, canReadDirectOrderFinance)');
    expect(directOrders).toContain('projectDentalLabDirectOrderEventNote(event.note, membership.role, canReadDirectOrderFinance)');
  });

  it('requires effective write permission for workflow, technician assignment, QC, remake and delivery', () => {
    const operations = [
      ["labPlatformRouter.patch('/orders/:id/status'", "labPlatformRouter.post('/orders/:id/shipment'"],
      ["labPlatformRouter.post('/orders/:id/shipment'", "labPlatformRouter.post('/orders/:id/shipment/delivery-confirmation'"],
      ["labPlatformRouter.post('/orders/:id/shipment/delivery-confirmation'", "labPlatformRouter.patch('/orders/:id/technician'"],
      ["labPlatformRouter.patch('/orders/:id/technician'", "labPlatformRouter.patch('/orders/:id/qc'"],
      ["labPlatformRouter.patch('/orders/:id/qc'", "labPlatformRouter.patch('/orders/:id/remake-request'"],
      ["labPlatformRouter.patch('/orders/:id/remake-request'", "labPlatformRouter.post('/orders/:id/invoice'"],
    ];
    for (const [start, end] of operations) {
      expect(routeBetween(start, end)).toContain("hasLabPermission(membership, 'lab.write')");
    }
  });

  it('requires billing.manage to issue an invoice and staff.read to inspect the team', () => {
    const invoice = routeBetween("labPlatformRouter.post('/orders/:id/invoice'", "labPlatformRouter.get('/team'");
    const team = routeBetween("labPlatformRouter.get('/team'", "labPlatformRouter.post('/assign'");
    expect(invoice).toContain("hasLabPermission(membership, 'billing.manage')");
    expect(team).toContain("permissionPolicy.permissions.includes('staff.read')");
    expect(team).toContain("permissionPolicy.denied.includes('staff.read')");
  });
});
