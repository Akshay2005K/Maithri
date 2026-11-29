import { readRequestAuth } from "@/lib/requestAuth";
import { NextResponse } from "next/server";
import { getModerationStatus } from "@/lib/moderationServer";

export async function GET(request: Request) {
  try {
    const unauthorized = () => NextResponse.json({}, { status: 401 });
    const credentials = readRequestAuth(request, {
      missingToken: unauthorized,
      invalidSession: unauthorized,
    });
    if (!credentials.ok) return credentials.response;
    const auth = await credentials.verify();
    if (!auth.ok) return auth.response;
    return NextResponse.json(await getModerationStatus(auth.supabaseAdmin, auth.user.id), {
      headers: { "Cache-Control": "no-store" },
    });
  } catch {
    return NextResponse.json({}, { status: 503 });
  }
}
