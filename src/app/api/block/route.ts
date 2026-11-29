import { NextResponse } from "next/server";
import { getSupabaseAdmin } from "@/lib/supabaseAdmin";
import { endActiveMatchCalls } from "@/lib/callsServer";

export async function POST(request: Request) {
  try {
    const authHeader = request.headers.get("authorization");
    const token = authHeader?.startsWith("Bearer ")
      ? authHeader.slice(7).trim()
      : null;

    if (!token) {
      return NextResponse.json(
        { error: "Missing authorization token." },
        { status: 401 }
      );
    }

    const body = await request.json().catch(() => ({}));
    const reportedId =
      typeof body?.reportedId === "string" ? body.reportedId.trim() : "";
    const reason = typeof body?.reason === "string" ? body.reason.trim() : "";
    const matchId =
      typeof body?.matchId === "string" ? body.matchId.trim() : "";

    if (!matchId || !reportedId || !reason) {
      return NextResponse.json(
        { error: "Missing matchId, reportedId or reason." },
        { status: 400 }
      );
    }

    const supabaseAdmin = getSupabaseAdmin();
    const {
      data: { user },
      error: verifyError,
    } = await supabaseAdmin.auth.getUser(token);

    if (verifyError || !user) {
      return NextResponse.json(
        { error: "Invalid or expired session." },
        { status: 401 }
      );
    }

    const { data: match, error: matchError } = await supabaseAdmin
      .from("matches")
      .select("user_a, user_b")
      .eq("id", matchId)
      .maybeSingle();

    if (matchError && matchError.code !== "22P02") {
      return NextResponse.json({ error: "Could not verify match." }, { status: 500 });
    }

    const partnerId = match?.user_a === user.id ? match.user_b
      : match?.user_b === user.id ? match.user_a : null;
    if (!partnerId || partnerId === user.id || reportedId !== partnerId) {
      return NextResponse.json({ error: "Invalid match or report target." }, { status: 403 });
    }

    const { error: blockErr } = await supabaseAdmin
      .from("reports_blocks")
      .insert({
        reporter_id: user.id,
        reported_id: partnerId,
        reason,
      });

    if (blockErr) {
      return NextResponse.json({ error: blockErr.message }, { status: blockErr.code === "PT429" ? 429 : 500 });
    }

    await endActiveMatchCalls(supabaseAdmin, matchId);

    return NextResponse.json({ ok: true });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to block user." },
      { status: 500 }
    );
  }
}
