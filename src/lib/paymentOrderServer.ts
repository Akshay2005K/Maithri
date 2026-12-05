import { readRequestAuth } from "@/lib/requestAuth";
import { NextResponse } from "next/server";
import { getSupabaseAdmin } from "@/lib/supabaseAdmin";
import {
  CashfreeSandboxError,
  getCashfreeSandboxConfig,
  verifyAndApplyCashfreeOrder,
} from "@/lib/cashfreeServer";

// Public read-only status check keyed by unguessable 96-bit order_id so
// cross-device QR payments (e.g. phone browser without a session) can display
// the server-verified status without exposing any PII.
export async function orderStatus(request: Request, verify: boolean, resourceId?: string) {
  try {
    getCashfreeSandboxConfig();

    const { searchParams } = new URL(request.url);
    const orderId = resourceId ?? (searchParams.get("order_id")?.trim() || "");

    if (!orderId || !/^phav_[a-f0-9]{24}$/i.test(orderId)) {
      return NextResponse.json(
        { error: "Invalid order ID." },
        { status: 400 }
      );
    }

    let ownerId: string | undefined;
    if (request.headers.has("authorization")) {
      const credentials = readRequestAuth(request);
      if (!credentials.ok) return credentials.response;
      const auth = await credentials.verify();
      if (!auth.ok) return auth.response;
      ownerId = auth.user.id;
    }
    const supabaseAdmin = getSupabaseAdmin();
    const href = `/api/payment-orders/${orderId}`;
    const links = { self: href };
    const pendingActions = { verify: { method: "POST", href: `${href}/verifications` } };
    if (!verify) {
      const order = supabaseAdmin.from("payments")
        .select("status, plan").eq("cashfree_order_id", orderId);
      if (ownerId) order.eq("user_id", ownerId);
      const { data, error } = await order.maybeSingle();
      if (error) return NextResponse.json({ error: "Could not read order." }, { status: 500 });
      if (!data) return NextResponse.json({ error: "Order not found." }, { status: 404 });
      return NextResponse.json({
        status: data.status === "created" ? "pending" : data.status,
        plan: data.plan,
        links,
        actions: data.status === "created" ? pendingActions : {},
      }, { headers: { "Cache-Control": "no-store" } });
    }

    const result = await verifyAndApplyCashfreeOrder(supabaseAdmin, orderId, ownerId);

    if (!result.ok) {
      return NextResponse.json(
        { error: result.error },
        { status: result.httpStatus }
      );
    }

    return NextResponse.json(
      {
        status: result.status,
        plan: result.plan,
        ...(ownerId ? { planExpiresAt: result.planExpiresAt ?? null } : {}),
        links,
        actions: result.status === "pending" ? pendingActions : {},
      },
      { headers: { "Cache-Control": "no-store" } }
    );
  } catch (err) {
    if (err instanceof CashfreeSandboxError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    return NextResponse.json(
      { error: "Could not check payment status." },
      { status: 500 }
    );
  }
}

