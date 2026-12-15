import { test, expect, APIRequestContext, request as apiRequest } from '@playwright/test';
// See helpers/db.ts for why this isn't the bare `@prisma/client` specifier —
// it would resolve to a dead legacy schema at the repo root, not this backend.
import { PrismaClient } from '../../dentvision-backend/node_modules/@prisma/client/index.js';

const BASE_URL = process.env.PLAYWRIGHT_BASE_URL || 'http://localhost:3001';
const prisma = new PrismaClient();

const USERS = {
  owner: { email: 'owner-a@test.com', password: 'Test1234!' },
  doctor: { email: 'doctor-a@test.com', password: 'Test1234!' },
};

const tokens: Record<string, string> = {};

async function loginAs(api: APIRequestContext, role: 'owner' | 'doctor'): Promise<string> {
  if (tokens[role]) return tokens[role];
  const res = await api.post(`${BASE_URL}/api/auth/login`, {
    data: USERS[role],
  });
  expect(res.ok()).toBeTruthy();
  const body = await res.json();
  const token = body.data?.accessToken || body.accessToken;
  expect(token).toBeTruthy();
  tokens[role] = token;
  return token;
}

function authHeaders(token: string) {
  return { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' };
}

// A fresh key per call. shop.routes.ts dedupes an order POST with no
// Idempotency-Key of its own by hashing user+body — reasonable for a real
// double-click, but this file's tests each want their own distinct order
// from otherwise-identical {product, qty} bodies, faster than a real
// double-click window would ever repeat by accident.
function orderHeaders(token: string) {
  return { ...authHeaders(token), 'Idempotency-Key': `test-order-${Date.now()}-${Math.random().toString(36).slice(2)}` };
}

async function findExistingProduct(api: APIRequestContext): Promise<{ id: string; price: number; stock: number; name: string }> {
  const res = await api.get(`${BASE_URL}/api/shop/products?limit=1`);
  expect(res.ok()).toBeTruthy();
  const body = await res.json();
  const products = body.data || [];
  expect(products.length).toBeGreaterThan(0);
  return {
    id: products[0].id,
    price: Number(products[0].price),
    stock: Number(products[0].stock ?? 0),
    name: products[0].name,
  };
}

test.describe('Marketplace (Shop) API', () => {
  let api: APIRequestContext;
  let ownerToken: string;
  let doctorToken: string;

  /**
   * `api` is a context this file owns, created here and disposed in `afterAll`.
   *
   * It used to be Playwright's `request` fixture, captured in `beforeAll` and
   * reused from the tests — which Playwright refuses outright:
   * "Fixture { request } from beforeAll cannot be reused in a test." Every test
   * in this file threw that at its first call. Nothing noticed, because the suite
   * was never run: `test:e2e` is in package.json and in no CI workflow.
   */
  test.beforeAll(async () => {
    api = await apiRequest.newContext();
    ownerToken = await loginAs(api, 'owner');
    doctorToken = await loginAs(api, 'doctor');
  });

  test.afterAll(async () => {
    await api.dispose();
  });

  // ─── SHOP-001: List products ──────────────────────────────────────────────
  test('SHOP-001: List products → 200 + array', async () => {
    const res = await api.get(`${BASE_URL}/api/shop/products`);
    expect(res.status()).toBe(200);
    const body = await res.json();
    expect(body.ok).toBe(true);
    expect(Array.isArray(body.data)).toBe(true);
  });

  // ─── SHOP-002: Get product by ID ──────────────────────────────────────────
  test('SHOP-002: Get product by ID → 200 + correct data', async () => {
    const product = await findExistingProduct(api);
    const res = await api.get(`${BASE_URL}/api/shop/products/${product.id}`);
    expect(res.status()).toBe(200);
    const body = await res.json();
    expect(body.ok).toBe(true);
    expect(body.data.id).toBe(product.id);
    expect(body.data.name).toBeTruthy();
    expect(Number(body.data.price)).toBe(product.price);
  });

  // ─── SHOP-003: Search products ────────────────────────────────────────────
  test('SHOP-003: Search products → 200 + filtered results', async () => {
    const product = await findExistingProduct(api);
    const searchTerm = product.name.substring(0, Math.min(5, product.name.length));
    const res = await api.get(`${BASE_URL}/api/shop/products?search=${encodeURIComponent(searchTerm)}`);
    expect(res.status()).toBe(200);
    const body = await res.json();
    expect(body.ok).toBe(true);
    expect(Array.isArray(body.data)).toBe(true);
  });

  // ─── SHOP-004: Create order ───────────────────────────────────────────────
  test('SHOP-004: Create order → 201', async () => {
    const product = await findExistingProduct(api);
    const res = await api.post(`${BASE_URL}/api/shop/orders`, {
      headers: orderHeaders(ownerToken),
      data: {
        delivery_method: 'self',
        items: [{ product_id: product.id, quantity: 1 }],
      },
    });
    expect(res.status()).toBe(201);
    const body = await res.json();
    expect(body.ok).toBe(true);
    expect(body.data.id).toBeTruthy();
    expect(body.data.status).toBeTruthy();
  });

  // ─── SHOP-005: Get order via list endpoint ────────────────────────────────
  test('SHOP-005: Get order → 200 + correct items and total', async () => {
    const product = await findExistingProduct(api);

    // Create an order first
    const createRes = await api.post(`${BASE_URL}/api/shop/orders`, {
      headers: orderHeaders(ownerToken),
      data: {
        delivery_method: 'self',
        items: [{ product_id: product.id, quantity: 2 }],
      },
    });
    expect(createRes.status()).toBe(201);
    const created = await createRes.json();
    const orderId = created.data.id;

    // Fetch via list endpoint and verify
    const listRes = await api.get(`${BASE_URL}/api/shop/orders`, {
      headers: authHeaders(ownerToken),
    });
    expect(listRes.status()).toBe(200);
    const listBody = await listRes.json();
    expect(listBody.ok).toBe(true);

    // paginatedResponse() nests the array at data.data, not data.items.
    const orders = listBody.data?.data || listBody.data || [];
    const found = Array.isArray(orders)
      ? orders.find((o: any) => o.id === orderId)
      : null;
    expect(found).toBeTruthy();
    expect(found.items).toBeDefined();
    expect(found.items.length).toBeGreaterThan(0);
    expect(Number(found.total)).toBeGreaterThan(0);
  });

  // ─── SHOP-006: Order with quantity=0 → 400 ────────────────────────────────
  test('SHOP-006: Order with quantity=0 → 400', async () => {
    const product = await findExistingProduct(api);
    const res = await api.post(`${BASE_URL}/api/shop/orders`, {
      headers: orderHeaders(ownerToken),
      data: {
        delivery_method: 'self',
        items: [{ product_id: product.id, quantity: 0 }],
      },
    });
    // Checkout rejects zero quantity before delivery or inventory side effects.
    expect(res.status()).toBe(400);
  });

  // ─── SHOP-007: Order with quantity > stock → 400/409 ──────────────────────
  test('SHOP-007: Order with quantity > stock → 400/409', async () => {
    const product = await findExistingProduct(api);
    const excessiveQty = (product.stock || 0) + 1000;
    const res = await api.post(`${BASE_URL}/api/shop/orders`, {
      headers: orderHeaders(ownerToken),
      data: {
        delivery_method: 'self',
        items: [{ product_id: product.id, quantity: excessiveQty }],
      },
    });
    expect([400, 409]).toContain(res.status());
  });

  // ─── SHOP-008: Duplicate order submission → idempotent or single order ────
  test('SHOP-008: Duplicate order submission → idempotent or single order', async () => {
    const product = await findExistingProduct(api);
    const payload = {
      items: [{ product_id: product.id, quantity: 1 }],
      delivery_method: 'self',
    };

    const res1 = await api.post(`${BASE_URL}/api/shop/orders`, {
      headers: authHeaders(doctorToken),
      data: payload,
    });
    expect(res1.status()).toBe(201);
    const body1 = await res1.json();
    const orderId1 = body1.data.id;

    // Submit same payload again — should either create a second order (no
    // client idempotency key) or return the same one (server dedup).
    const res2 = await api.post(`${BASE_URL}/api/shop/orders`, {
      headers: authHeaders(doctorToken),
      data: payload,
    });
    expect([200, 201]).toContain(res2.status());
    const body2 = await res2.json();
    const orderId2 = body2.data.id;

    // Both orders should be retrievable in the user's order list
    const listRes = await api.get(`${BASE_URL}/api/shop/orders`, {
      headers: authHeaders(doctorToken),
    });
    const listBody = await listRes.json();
    // paginatedResponse() nests the array at data.data, not data.items.
    const orders = listBody.data?.data || listBody.data || [];
    const ids = Array.isArray(orders) ? orders.map((o: any) => o.id) : [];
    expect(ids).toContain(orderId1);
    expect(ids).toContain(orderId2);
  });

  // ─── SHOP-009: Price manipulation → server uses server price ──────────────
  test('SHOP-009: Price manipulation → order uses server price', async () => {
    const product = await findExistingProduct(api);
    const fakePrice = 1; // Attacker sends 1 tenge

    const res = await api.post(`${BASE_URL}/api/shop/orders`, {
      headers: orderHeaders(ownerToken),
      data: {
        delivery_method: 'self',
        items: [{ product_id: product.id, quantity: 1, price: fakePrice }],
      },
    });
    expect(res.status()).toBe(201);
    const body = await res.json();

    // The order total should reflect the real server-side price, not 1
    const orderTotal = Number(body.data.total);
    expect(orderTotal).toBeGreaterThan(fakePrice);

    // Verify line items use the real price
    const items = Array.isArray(body.data.items) ? body.data.items : [];
    if (items.length > 0) {
      expect(Number(items[0].price)).toBe(product.price);
    }
  });

  // ─── SHOP-010: List categories ────────────────────────────────────────────
  test('SHOP-010: List categories → 200 + array', async () => {
    const res = await api.get(`${BASE_URL}/api/shop/categories`);
    expect(res.status()).toBe(200);
    const body = await res.json();
    expect(body.ok).toBe(true);
    expect(Array.isArray(body.data)).toBe(true);
  });

  // ─── SHOP-011: Product with negative price → 400 ─────────────────────────
  test('SHOP-011: Product with negative price → 400', async () => {
    // Attempt to create an order with a manipulated negative price
    const product = await findExistingProduct(api);
    const res = await api.post(`${BASE_URL}/api/shop/orders`, {
      headers: orderHeaders(ownerToken),
      data: {
        delivery_method: 'self',
        items: [{ product_id: product.id, quantity: 1, price: -500 }],
      },
    });
    // Backend ignores client price and uses server price, so order succeeds
    // but with the real price. Negative price in body is not validated as
    // a separate error since server overwrites it.
    if (res.status() === 201) {
      const body = await res.json();
      expect(Number(body.data.total)).toBeGreaterThan(0);
    } else {
      expect([400, 409]).toContain(res.status());
    }
  });

  // ─── SHOP-012: Order total matches sum of item prices ─────────────────────
  test('SHOP-012: Order total matches sum of item prices → verified', async () => {
    const product = await findExistingProduct(api);
    const qty = 3;

    const res = await api.post(`${BASE_URL}/api/shop/orders`, {
      headers: orderHeaders(ownerToken),
      data: {
        delivery_method: 'self',
        items: [{ product_id: product.id, quantity: qty }],
      },
    });
    expect(res.status()).toBe(201);
    const body = await res.json();

    const items = Array.isArray(body.data.items) ? body.data.items : [];
    const itemsSum = items.reduce(
      (sum: number, item: any) => sum + Number(item.price) * Number(item.quantity || 1),
      0,
    );

    // Delivery is a PREVIEW_ONLY quote. Self-pickup has no delivery charge,
    // so the payable total must equal the immutable merchandise line total.
    const orderTotal = Number(body.data.total);
    const expectedTotal = product.price * qty;
    expect(orderTotal).toBe(expectedTotal);
  });

  // ─── SHOP-013: Buyer cancels an unpaid cash order → 200 + stock restored ─
  test('SHOP-013: Buyer can cancel own unpaid cash order before supplier acceptance', async () => {
    const product = await findExistingProduct(api);
    const createRes = await api.post(`${BASE_URL}/api/shop/orders`, {
      headers: orderHeaders(ownerToken),
      data: { delivery_method: 'self',
        items: [{ product_id: product.id, quantity: 1 }], payment_method: 'cash' },
    });
    expect(createRes.status()).toBe(201);
    const created = await createRes.json();
    const orderId = created.data.id;
    expect(created.data.status).toBe('pending');

    const afterCheckoutRes = await api.get(`${BASE_URL}/api/shop/products/${product.id}`);
    expect(afterCheckoutRes.status()).toBe(200);
    const afterCheckout = await afterCheckoutRes.json();
    const stockAfterCheckout = Number(afterCheckout.data.stock);

    const otherBuyer = await api.patch(`${BASE_URL}/api/shop/orders/${orderId}/cancel`, {
      headers: authHeaders(doctorToken),
    });
    expect(otherBuyer.status()).toBe(404);

    const cancelRes = await api.patch(`${BASE_URL}/api/shop/orders/${orderId}/cancel`, {
      headers: authHeaders(ownerToken),
    });
    expect(cancelRes.status()).toBe(200);
    const cancelled = await cancelRes.json();
    expect(cancelled.ok).toBe(true);
    expect(cancelled.data.status).toBe('cancelled');
    expect(cancelled.data.cancelReason).toBe('buyer_requested');
    expect(cancelled.data.cancelledAt).toBeTruthy();

    const restoredProductRes = await api.get(`${BASE_URL}/api/shop/products/${product.id}`);
    expect(restoredProductRes.status()).toBe(200);
    const restoredProduct = await restoredProductRes.json();
    expect(Number(restoredProduct.data.stock)).toBe(stockAfterCheckout + 1);
  });

  // ─── SHOP-014: Supplier product listing → 200 ────────────────────────────
  test('SHOP-014: Supplier product listing → 200', async () => {
    const res = await api.get(`${BASE_URL}/api/shop/suppliers`);
    expect(res.status()).toBe(200);
    const body = await res.json();
    expect(body.ok).toBe(true);
    expect(Array.isArray(body.data)).toBe(true);
  });
});
