import { readRequestAuth } from "@/lib/requestAuth";
import { NextResponse } from "next/server";
import { VALID_CLOSURE_REASON_KEYS } from "@/lib/closureReasons";
import { endActiveMatchCalls } from "@/lib/callsServer";

// Server-only route delegating to unmatch_match RPC so /api/unmatch and
// /api/match-action share one atomic database mechanism.
export async function POST(request: Request) {
  try {
    const credentials = readRequestAuth(request, {
      verifiedEmail: { message: "Verify your email before managing matches." },
    });
    if (!credentials.ok) return credentials.response;

    const body = await request.json().catch(() => ({}));
    const matchId = typeof body.matchId === "string" ? body.matchId.trim() : "";
    const reason = typeof body.reason === "string" ? body.reason.trim() : "";

    if (!matchId) {
      return NextResponse.json(
        { error: "Missing matchId." },
        { status: 400 }
      );
    }

    if (!VALID_CLOSURE_REASON_KEYS.has(reason)) {
      return NextResponse.json(
        { error: "Select a valid reason before unmatching." },
        { status: 400 }
      );
    }

    const auth = await credentials.verify();
    if (!auth.ok) return auth.response;
    const { user, supabaseAdmin } = auth;

    const { error: rpcErr } = await supabaseAdmin.rpc("unmatch_match", {
      p_match_id: matchId,
      p_user_id: user.id,
      p_reason: reason,
    });

    if (rpcErr) {
      const msg = rpcErr.message;
      const status = msg.includes("NOT_PARTICIPANT")
        ? 403
        : msg.includes("MATCH_NOT_FOUND")
          ? 404
          : msg.includes("ALREADY_CLOSED") ||
              msg.includes("UNMATCH_REQUIRES_MESSAGES")
            ? 409
            : 500;
      return NextResponse.json({ error: msg }, { status });
    }

    await endActiveMatchCalls(supabaseAdmin, matchId);

    return NextResponse.json({ ok: true });
  } catch (err) {
    return NextResponse.json(
      {
        error: err instanceof Error ? err.message : "Failed to unmatch.",
      },
      { status: 500 }
    );
  }
}
