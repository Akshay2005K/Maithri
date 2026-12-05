import { readRequestAuth } from "@/lib/requestAuth";
import { NextResponse } from "next/server";
import { getModerationStatus } from "@/lib/moderationServer";
import { deleteLiveKitRoom } from "@/lib/livekitServer";

const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const ACTIONS = ["review", "dismiss", "warn", "suspend", "restore"];

async function authenticate(request: Request) {
  const founder = process.env.MAITHRI_FOUNDER_USER_ID?.trim();
  if (!founder) return null;
  const credentials = readRequestAuth(request, {
    verifiedEmail: { message: "Founder access is required." },
  });
  if (!credentials.ok) return null;
  const auth = await credentials.verify();
  return auth.ok && auth.user.id === founder
    ? { admin: auth.supabaseAdmin, user: auth.user }
    : null;
}

function reply(body: unknown, status = 200) {
  return NextResponse.json(body, { status, headers: { "Cache-Control": "no-store" } });
}

export async function readModeration(request: Request, resourceId?: string) {
  try {
    const access = await authenticate(request);
    if (!access) return reply({ error: "Founder access is required." }, 403);
    const { searchParams } = new URL(request.url);
    if (searchParams.get("access") === "1") return reply({ allowed: true });
    const id = resourceId ?? searchParams.get("id");
    if (!id) {
      const status = searchParams.get("status") ?? "open";
      const page = Number(searchParams.get("page") ?? "0");
      if (!["open", "in_review", "resolved"].includes(status) || !Number.isSafeInteger(page) || page < 0 || page > 100000) {
        return reply({ error: "Invalid queue filter." }, 400);
      }
      const { data, error, count } = await access.admin.from("reports_blocks")
        .select("id, reason, created_at, moderation_status", { count: "exact" })
        .eq("moderation_status", status)
        .order("created_at", { ascending: false }).order("id")
        .range(page * 25, page * 25 + 24);
      if (error) throw error;
      return reply({ reports: data, total: count });
    }
    if (!UUID.test(id)) return reply({ error: "Invalid report ID." }, 400);
    const { data: report, error } = await access.admin.from("reports_blocks")
      .select("id, reason, created_at, moderation_status, reported_id")
      .eq("id", id).maybeSingle();
    if (error) throw error;
    if (!report) return reply({ error: "Report no longer exists." }, 404);

    const [profile, actions, account] = await Promise.all([
      access.admin.from("profiles").select("id, full_name, city, role_title").eq("id", report.reported_id).maybeSingle(),
      access.admin.from("moderation_actions").select("id, action, reason, notice, actor_id, created_at")
        .eq("user_id", report.reported_id).order("created_at", { ascending: false }).limit(50),
      getModerationStatus(access.admin, report.reported_id),
    ]);
    if (profile.error || actions.error) throw new Error("Could not load report details.");
    const suspended = account?.suspended ?? false;
    const href = `/api/moderation/reports/${id}`;
    const available = report.moderation_status === "resolved" ? [] : ["review", "dismiss", "warn", "suspend"];
    if (suspended) available.push("restore");
    const controls = Object.fromEntries(available.map((action) => [
      action, { href: `${href}/decisions`, method: "POST", body: { action } },
    ]));
    return reply({ report, profile: profile.data, actions: actions.data, suspended, links: { self: href }, controls });
  } catch {
    return reply({ error: "Could not load moderation data." }, 500);
  }
}

export async function createModerationDecision(request: Request, resourceId?: string) {
  try {
    const access = await authenticate(request);
    if (!access) return reply({ error: "Founder access is required." }, 403);
    const body = await request.json().catch(() => null);
    const id = resourceId ?? body?.id;
    const action = body?.action;
    const reason = typeof body?.reason === "string" ? body.reason.trim() : "";
    const notice = typeof body?.notice === "string" ? body.notice.trim() : "";
    const sendsNotice = ["warn", "suspend", "restore"].includes(action);
    if (typeof id !== "string" || !UUID.test(id) || !ACTIONS.includes(action)
      || !reason || reason.length > 1000 || (sendsNotice && (!notice || notice.length > 1000))) {
      return reply({ error: "Enter a valid action, reason, and any required account notice." }, 400);
    }
    const { data: rooms, error } = await access.admin.rpc("moderate_report", {
      p_report: id, p_actor: access.user.id, p_action: action, p_reason: reason,
      p_notice: sendsNotice ? notice : null,
    });
    if (error) {
      if (error.code === "22023") return reply({ error: error.message }, 409);
      if (error.code === "P0002") return reply({ error: "Report no longer exists." }, 404);
      throw error;
    }
    await Promise.all((rooms as string[]).map(deleteLiveKitRoom));
    return reply({ ok: true });
  } catch {
    return reply({ error: "Could not save the moderation decision." }, 500);
  }
}
