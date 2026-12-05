export function cityKey(city: string): string {
  const normalized = city.normalize("NFC").trim().replace(/\s+/g, " ").toLowerCase();
  if (normalized === "bangalore") return "bengaluru";
  if (normalized === "mysore") return "mysuru";
  return normalized;
}

export interface DeviceLocation {
  latitude: number;
  longitude: number;
}

export interface VerifiedLocation {
  city: string;
  token: string;
  expiresAt: number;
}

export function readDeviceLocation(value: unknown): DeviceLocation | null {
  if (!value || typeof value !== "object") return null;
  const { latitude, longitude } = value as Partial<DeviceLocation>;
  if (typeof latitude !== "number" || typeof longitude !== "number" ||
      !Number.isFinite(latitude) || !Number.isFinite(longitude) ||
      Math.abs(latitude) > 90 || Math.abs(longitude) > 180) return null;
  return { latitude, longitude };
}

export function readApproximateLocation(value: unknown): DeviceLocation | null {
  const location = readDeviceLocation(value);
  if (!location) return null;
  return {
    latitude: Math.round(location.latitude * 50) / 50,
    longitude: Math.round(location.longitude * 50) / 50,
  };
}

export function approximateDistanceLabel(a: DeviceLocation, b: DeviceLocation): string {
  const radians = Math.PI / 180;
  const halfLatitude = (b.latitude - a.latitude) * radians / 2;
  const halfLongitude = (b.longitude - a.longitude) * radians / 2;
  const haversine = Math.sin(halfLatitude) ** 2 +
    Math.cos(a.latitude * radians) * Math.cos(b.latitude * radians) *
    Math.sin(halfLongitude) ** 2;
  const km = 12742 * Math.asin(Math.sqrt(Math.min(1, haversine)));
  return km < 5 ? "Within about 5 km" : `About ${Math.round(km / 5) * 5} km away`;
}
