import { readRequestAuth } from "@/lib/requestAuth";
import { NextResponse } from "next/server";
import { getOrCreateTodaysMatchesForUser } from "@/lib/matching";
import type { Profile } from "@/lib/supabase";
import { getModerationStatus } from "@/lib/moderationServer";
import { withServerTiming } from "@/lib/serverTiming";

// Server-only route for generating and fetching today's curated matches.
// Enforces the 3/day cap, Privacy Shield, blocks, and returns only SafePartnerProfile fields.
export async function POST(request: Request) {
  return withServerTiming((mark) => getMatches(request, mark));
}

async function getMatches(request: Request, mark: (stage: string) => void) {
  try {
    const credentials = readRequestAuth(request, {
      verifiedEmail: { message: "Verify your email before viewing matches." },
    });
    if (!credentials.ok) return credentials.response;

    const auth = await credentials.verify();
    mark("auth");
    if (!auth.ok) return auth.response;
    const { user, supabaseAdmin } = auth;

    const [moderation, { data: myProfile, error: profileErr }] = await Promise.all([
      getModerationStatus(supabaseAdmin, user.id),
      supabaseAdmin.from("profiles").select("*").eq("id", user.id).maybeSingle(),
    ]);
    mark("viewer");
    if (moderation?.suspended) {
      return NextResponse.json({ error: "Your account is suspended." }, { status: 403 });
    }

    if (profileErr || !myProfile) {
      return NextResponse.json(
        { error: "Profile not found. Complete onboarding first." },
        { status: 404 }
      );
    }

    const result = await getOrCreateTodaysMatchesForUser(
      myProfile as Profile,
      supabaseAdmin,
      mark
    );

    return NextResponse.json(result, {
      headers: { "Cache-Control": "no-store" },
    });
  } catch (err) {
    return NextResponse.json(
      {
        error:
          err instanceof Error ? err.message : "Failed to load matches.",
      },
      { status: 500 }
    );
  }
}
