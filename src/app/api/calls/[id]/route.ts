import { handleCallRespondAction } from "@/lib/callsServer";
import { getCallControls } from "@/lib/callControls";
import { createClient } from "@supabase/supabase-js";
import { NextResponse } from "next/server";
import { readRequestAuth } from "@/lib/requestAuth";

export async function GET(request: Request, context: { params: Promise<{ id: string }> }) {
  const credentials = readRequestAuth(request, { verifiedEmail: { message: "Verify your email first." } });
  if (!credentials.ok) return credentials.response;
  const auth = await credentials.verify();
  if (!auth.ok) return auth.response;
  const { id } = await context.params;
  if (!/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(id)) {
    return NextResponse.json({ error: "Invalid call ID." }, { status: 400 });
  }
  // Query under the member's RLS policies, including match visibility.
  const db = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, {
    global: { headers: { Authorization: `Bearer ${auth.token}` } },
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data, error } = await db.from("calls").select("id, status, call_type, caller_id, callee_id")
    .eq("id", id).maybeSingle();
  if (error) return NextResponse.json({ error: "Could not read call." }, { status: 500 });
  if (!data) return NextResponse.json({ error: "Call not found." }, { status: 404 });
  const { caller_id, callee_id, ...call } = data;
  if (auth.user.id !== caller_id && auth.user.id !== callee_id) {
    return NextResponse.json({ error: "Call not found." }, { status: 404 });
  }
  return NextResponse.json({
    call,
    links: { self: `/api/calls/${id}` },
    actions: getCallControls(id, data.status, callee_id === auth.user.id),
  });
}

export async function PATCH(request: Request, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  if (!/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(id)) {
    return NextResponse.json({ error: "Invalid call ID." }, { status: 400 });
  }
  return handleCallRespondAction(request, undefined, id);
}
