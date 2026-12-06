import { createClient } from "@supabase/supabase-js";
import { NextResponse } from "next/server";
import { readRequestAuth } from "@/lib/requestAuth";
import { updateMatch } from "@/lib/matchActionServer";

const validId = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

export async function GET(request: Request, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  if (!validId.test(id)) return NextResponse.json({ error: "Invalid match ID." }, { status: 400 });
  const credentials = readRequestAuth(request, { verifiedEmail: { message: "Verify your email first." } });
  if (!credentials.ok) return credentials.response;
  const auth = await credentials.verify();
  if (!auth.ok) return auth.response;
  const { user, supabaseAdmin } = auth;
  const member = createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    { global: { headers: { Authorization: `Bearer ${auth.token}` } },
      auth: { persistSession: false, autoRefreshToken: false } },
  );
  const { data: allowed, error: accessError } = await member.rpc("can_read_match", { p_match_id: id });
  if (accessError) return NextResponse.json({ error: "Could not check match access." }, { status: 500 });
  if (!allowed) return NextResponse.json({ error: "Match not found." }, { status: 404 });
  const { data: match, error } = await supabaseAdmin.from("matches")
    .select("id, user_a, user_b, action_state, closed_at, unmatched_at")
    .eq("id", id).or(`user_a.eq.${user.id},user_b.eq.${user.id}`).maybeSingle();
  if (error) return NextResponse.json({ error: "Could not read match." }, { status: 500 });
  if (!match) return NextResponse.json({ error: "Match not found." }, { status: 404 });

  const href = `/api/matches/${id}`;
  const edit = (body: Record<string, string | boolean | null>) => ({
    href, method: "PATCH", contentType: "application/merge-patch+json", body,
  });
  const myAction = match.action_state?.[user.id] ?? null;
  const closed = Boolean(match.closed_at || match.unmatched_at);
  let hasMessages = false;
  if (!closed) {
    const { data, error: messageError } = await supabaseAdmin.from("messages")
      .select("id").eq("match_id", id).limit(1);
    if (messageError) return NextResponse.json({ error: "Could not read match activity." }, { status: 500 });
    hasMessages = data.length > 0;
  }
  const actions = myAction === "unmatched" ? {} : closed
    ? { dismiss_unmatched: edit({ dismissed: true }) }
    : {
      like: edit({ myAction: "like" }),
      save: edit({ myAction: "save" }),
      clear: edit({ myAction: null }),
      ...(hasMessages ? { unmatch: edit({ closed: true }) } : { pass: edit({ myAction: "pass" }) }),
    };
  return NextResponse.json({ match: { id, closed, myAction, hasMessages }, links: { self: href }, actions });
}

export async function PATCH(request: Request, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  if (!validId.test(id)) return NextResponse.json({ error: "Invalid match ID." }, { status: 400 });
  return updateMatch(request, id);
}
