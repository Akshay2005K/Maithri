import type { SupabaseClient } from "@supabase/supabase-js";

export function getBearerToken(request: Request): string | null {
  const authorization = request.headers.get("authorization");
  return authorization?.startsWith("Bearer ")
    ? authorization.slice(7).trim()
    : null;
}

export async function getVerifiedUser(client: SupabaseClient, token: string) {
  const { data, error } = await client.auth.getUser(token);
  return error ? null : data.user;
}
