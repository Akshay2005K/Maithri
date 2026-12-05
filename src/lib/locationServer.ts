import { createHmac, timingSafeEqual } from "node:crypto";
import type { DeviceLocation } from "./location";

interface LocationCheck {
  userId: string;
  city: string;
  coordinates: DeviceLocation;
  expiresAt: number;
}

function sign(payload: string) {
  const secret = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!secret) throw new Error("Location verification is unavailable.");
  return createHmac("sha256", secret).update("maithri-location-v1:").update(payload).digest();
}

export function issueLocationCheck(userId: string, city: string, coordinates: DeviceLocation) {
  const check: LocationCheck = { userId, city, coordinates, expiresAt: Date.now() + 12 * 60 * 60 * 1000 };
  const payload = Buffer.from(JSON.stringify(check)).toString("base64url");
  return { token: `${payload}.${sign(payload).toString("base64url")}`, expiresAt: check.expiresAt };
}

export function readLocationCheck(token: unknown, userId: string): LocationCheck | null {
  if (typeof token !== "string" || token.length > 2048) return null;
  const parts = token.split(".");
  if (parts.length !== 2) return null;
  const [payload, encodedSignature] = parts;
  const signature = Buffer.from(encodedSignature, "base64url");
  const expected = sign(payload);
  if (signature.length !== expected.length || !timingSafeEqual(signature, expected)) return null;

  const check = JSON.parse(Buffer.from(payload, "base64url").toString()) as LocationCheck;
  return check.userId === userId && check.expiresAt > Date.now() ? check : null;
}

export async function detectCity(coordinates: DeviceLocation): Promise<string | null> {
  const apiKey = process.env.GEOAPIFY_API_KEY;
  if (!apiKey) throw new Error("Location verification is temporarily unavailable.");
  const params = new URLSearchParams({
    apiKey,
    lat: String(coordinates.latitude),
    lon: String(coordinates.longitude),
    format: "json",
    type: "city",
    lang: "en",
  });
  const response = await fetch(`https://api.geoapify.com/v1/geocode/reverse?${params}`, {
    cache: "no-store",
    signal: AbortSignal.timeout(8000),
  });
  if (!response.ok) throw new Error("Location verification is temporarily unavailable.");
  const data = await response.json();
  const result = data.results?.[0];
  const city = typeof result?.city === "string" ? result.city.trim() : "";
  return city && city.length <= 100 ? city : null;
}

