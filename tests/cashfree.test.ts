import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { it } from "node:test";
import type { SupabaseClient } from "@supabase/supabase-js";
import {
  createCashfreeSandboxOrder,
  verifyAndApplyCashfreeOrder,
  verifyCashfreeWebhookSignature,
} from "../src/lib/cashfreeServer";

process.env.CASHFREE_ENV = "sandbox";
process.env.CASHFREE_APP_ID = "TEST_fixture";
process.env.CASHFREE_SECRET_KEY = "fixture-secret";

it("creates an INR sandbox order and returns its checkout session", async (test) => {
  test.mock.method(globalThis, "fetch", async (url: string, init: RequestInit) => {
    assert.equal(url, "https://sandbox.cashfree.com/pg/orders");
    const body = JSON.parse(String(init.body));
    assert.equal(body.order_amount, 199);
    assert.equal(body.order_currency, "INR");
    return Response.json({ order_id: "order", payment_session_id: "session" });
  });
  const order = await createCashfreeSandboxOrder({
    orderId: "order", amountInr: 199, userId: "member",
    email: "fixture@example.com", returnUrl: "https://example.com/upgrade/result",
  });
  assert.deepEqual(order, { orderId: "order", paymentSessionId: "session" });
});

function paymentFixture() {
  const row = { id: "payment", user_id: "member", plan: "plus", amount_inr: 199,
    currency: "INR", status: "created" };
  let applications = 0;
  const query = {
    select: () => query,
    eq: () => query,
    maybeSingle: async () => ({ data: row, error: null }),
  };
  const client = {
    from: () => query,
    rpc: (name: string, args: unknown) => {
      assert.equal(name, "apply_cashfree_payment");
      assert.deepEqual(args, { payment_id: row.id });
      return { single: async () => {
        applications++;
        row.status = "paid";
        return { data: { payment_status: "paid", expires_at: "2026-12-29T00:00:00Z" }, error: null };
      } };
    },
  } as unknown as SupabaseClient;
  return { client, applications: () => applications };
}

it("applies a confirmed payment once across repeat verification", async (test) => {
  const fixture = paymentFixture();
  const fetch = test.mock.method(globalThis, "fetch", async () => Response.json({
    order_id: "order", order_status: "PAID", order_amount: 199, order_currency: "INR",
  }));
  const first = await verifyAndApplyCashfreeOrder(fixture.client, "order", "member");
  assert.equal(first.ok && first.planExpiresAt, "2026-12-29T00:00:00Z");
  assert.deepEqual(await verifyAndApplyCashfreeOrder(fixture.client, "order", "member"),
    { ok: true, plan: "plus", status: "paid" });
  assert.equal(fixture.applications(), 1);
  assert.equal(fetch.mock.callCount(), 1);
});

it("leaves an unpaid order pending without applying a plan", async (test) => {
  const fixture = paymentFixture();
  test.mock.method(globalThis, "fetch", async () => Response.json({
    order_id: "order", order_status: "ACTIVE", order_amount: 199, order_currency: "INR",
  }));
  assert.deepEqual(await verifyAndApplyCashfreeOrder(fixture.client, "order", "member"),
    { ok: true, plan: "plus", status: "pending" });
  assert.equal(fixture.applications(), 0);
});

it("checks the webhook signature against the original body", () => {
  const timestamp = "1795939200000";
  const rawBody = '{"type":"PAYMENT_SUCCESS_WEBHOOK"}';
  const signature = createHmac("sha256", "fixture-secret").update(timestamp + rawBody).digest("base64");
  assert.equal(verifyCashfreeWebhookSignature({ timestamp, rawBody, signature }), true);
  assert.equal(verifyCashfreeWebhookSignature({ timestamp, rawBody: rawBody + " ", signature }), false);
});
