import type { VerifiedLocation } from "./location";

const STORAGE_KEY = "maithri.location-check";

export function clearLocationCheck() {
  try {
    sessionStorage.removeItem(STORAGE_KEY);
  } catch {
    // Storage may be disabled in this browser.
  }
}

export function restoreLocationCheck(userId: string): VerifiedLocation | null {
  try {
    const raw = sessionStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const saved = JSON.parse(raw);
    if (saved.userId === userId && typeof saved.city === "string" &&
        typeof saved.token === "string" && Number.isFinite(saved.expiresAt) &&
        saved.expiresAt > Date.now()) {
      return { city: saved.city, token: saved.token, expiresAt: saved.expiresAt };
    }
  } catch {
    // Treat inaccessible or invalid storage as a missing check.
  }
  clearLocationCheck();
  return null;
}

export function saveLocationCheck(userId: string, location: VerifiedLocation) {
  try {
    sessionStorage.setItem(STORAGE_KEY, JSON.stringify({ ...location, userId }));
  } catch {
    // The current page can still use its in-memory check.
  }
}
