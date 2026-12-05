import { NextResponse } from "next/server";
import { readRequestAuth } from "@/lib/requestAuth";
import { detectCity, issueLocationCheck } from "@/lib/locationServer";
import { readApproximateLocation, readDeviceLocation } from "@/lib/location";

export async function POST(request: Request) {
  const credentials = readRequestAuth(request, {
    verifiedEmail: { message: "Verify your email before enabling location." },
  });
  if (!credentials.ok) return credentials.response;
  const auth = await credentials.verify();
  if (!auth.ok) return auth.response;

  const body = await request.json().catch(() => null);
  const coordinates = readDeviceLocation(body?.location);
  if (!coordinates) {
    return NextResponse.json({ error: "Your device did not provide a valid location." }, { status: 400 });
  }

  try {
    const city = await detectCity(coordinates);
    if (!city) return NextResponse.json({ error: "Could not identify your city. Try again." }, { status: 422 });
    const rounded = readApproximateLocation(coordinates)!;
    return NextResponse.json({
      city, ...issueLocationCheck(auth.user.id, city, rounded),
    }, { headers: { "Cache-Control": "no-store" } });
  } catch {
    return NextResponse.json({ error: "Location verification is temporarily unavailable." }, { status: 503 });
  }
}
