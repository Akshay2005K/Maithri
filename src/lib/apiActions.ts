import type { apiControls } from "./apiControls";

type EntryAction = keyof typeof apiControls;

// Keep the last discovered presence target so pagehide can issue its keepalive
// request synchronously, even when the directory needs revalidation.
let presenceHref: string | undefined;

export async function apiAction(action: EntryAction, options: RequestInit = {}, query = "", token?: string) {
  if (action === "presence" && options.keepalive && presenceHref) {
    return fetch(presenceHref, { ...options, mode: "same-origin" });
  }
  const entry = await fetch("/api", { credentials: "omit", signal: options.signal });
  if (!entry.ok) throw new Error("Could not load Maithri services.");
  const control = (await entry.json()).actions?.[action];
  if (!control || control.method !== (options.method ?? "GET") || typeof control.href !== "string") {
    throw new Error("This action is unavailable.");
  }
  const href = token === undefined ? control.href : control.href.replace(/\{[^}]+\}/, encodeURIComponent(token));
  if (action === "presence") presenceHref = href;
  return fetch(href + query, { ...options, mode: "same-origin" });
}
