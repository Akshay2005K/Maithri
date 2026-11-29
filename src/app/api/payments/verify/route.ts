import { readRequestAuth } from "@/lib/requestAuth";
import { NextResponse } from "next/server";
import {
  CashfreeSandboxError,
  getCashfreeSandboxConfig,
  verifyAndApplyCashfreeOrder,
} from "@/lib/cashfreeServer";

export async function POST(request: Request) {
  try {
    getCashfreeSandboxConfig();

    const credentials = readRequestAuth(request);
    if (!credentials.ok) return credentials.response;

    const body = await request.json().catch(() => ({}));
    const orderId =
      typeof body.orderId === "string" ? body.orderId.trim() : "";

    if (!orderId) {
      return NextResponse.json(
        { error: "Missing orderId." },
        { status: 400 }
      );
    }

    const auth = await credentials.verify();
    if (!auth.ok) return auth.response;
    const { user, supabaseAdmin } = auth;

    const result = await verifyAndApplyCashfreeOrder(
      supabaseAdmin,
      orderId,
      user.id
    );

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
        planExpiresAt: result.planExpiresAt ?? null,
      },
      { headers: { "Cache-Control": "no-store" } }
    );
  } catch (err) {
    if (err instanceof CashfreeSandboxError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    return NextResponse.json(
      {
        error:
          err instanceof Error ? err.message : "Failed to verify payment.",
      },
      { status: 500 }
    );
  }
}
