import { getBearerToken, getVerifiedUser } from "@/lib/requestAuth";
import { NextResponse } from "next/server";
import { getSupabaseAdmin } from "@/lib/supabaseAdmin";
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
    const token = getBearerToken(request);

    if (!token) {
      return NextResponse.json(
        { error: "Missing authorization token." },
        { status: 401 }
      );
    }

    const supabaseAdmin = getSupabaseAdmin();
    const user = await getVerifiedUser(supabaseAdmin, token);
    mark("auth");

    if (!user) {
      return NextResponse.json(
        { error: "Invalid or expired session." },
        { status: 401 }
      );
    }

    if (!user.email_confirmed_at) {
      return NextResponse.json(
        { error: "Verify your email before viewing matches." },
        { status: 403 }
      );
    }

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
