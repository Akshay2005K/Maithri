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
async function orderStatus(request: Request, verify: boolean) {
  try {
    getCashfreeSandboxConfig();

    const { searchParams } = new URL(request.url);
    const orderId = searchParams.get("order_id")?.trim() || "";

    if (!orderId || !/^phav_[a-f0-9]{24}$/i.test(orderId)) {
      return NextResponse.json(
        { error: "Invalid order ID." },
        { status: 400 }
      );
    }

    const supabaseAdmin = getSupabaseAdmin();
    if (!verify) {
      const { data, error } = await supabaseAdmin.from("payments")
        .select("status, plan").eq("cashfree_order_id", orderId).maybeSingle();
      if (error) return NextResponse.json({ error: "Could not read order." }, { status: 500 });
      if (!data) return NextResponse.json({ error: "Order not found." }, { status: 404 });
      return NextResponse.json({
        status: data.status === "created" ? "pending" : data.status,
        plan: data.plan,
        actions: data.status === "created" ? {
          verify: { method: "POST", href: "/api/payments/status?order_id=" + orderId }
        } : {}
      }, { headers: { "Cache-Control": "no-store" } });
    }

    const result = await verifyAndApplyCashfreeOrder(supabaseAdmin, orderId);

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

export function GET(request: Request) {
  return orderStatus(request, false);
}

export function POST(request: Request) {
  return orderStatus(request, true);
}