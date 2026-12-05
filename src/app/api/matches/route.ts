import { readRequestAuth } from "@/lib/requestAuth";
import { NextResponse } from "next/server";
import { getOrCreateTodaysMatchesForUser } from "@/lib/matching";
import { cityKey } from "@/lib/location";
import { readLocationCheck } from "@/lib/locationServer";
import type { Profile } from "@/lib/supabase";
import { getModerationStatus } from "@/lib/moderationServer";
import { withServerTiming } from "@/lib/serverTiming";

// Server-only route for generating and fetching today's curated matches.
// Enforces plan caps, Privacy Shield and blocks, and returns only safe partner fields.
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

    const body = await request.json().catch(() => null);
    const location = readLocationCheck(body?.locationToken, user.id);
    if (!location) {
      return NextResponse.json({ code: "LOCATION_REQUIRED", error: "Enable location before viewing matches." }, { status: 403 });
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

    if (cityKey(myProfile.city) !== cityKey(location.city)) {
      return NextResponse.json({ code: "LOCATION_REQUIRED", error: "Confirm your detected city before viewing matches." }, { status: 403 });
    }

    if (myProfile.share_approximate_distance) {
      const { error } = await supabaseAdmin.rpc("record_approximate_location", {
        p_user: user.id, p_latitude: location.coordinates.latitude, p_longitude: location.coordinates.longitude,
      });
      if (error) throw new Error(error.message);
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
