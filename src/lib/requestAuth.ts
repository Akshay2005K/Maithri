import { NextResponse } from "next/server";
import { getSupabaseAdmin } from "./supabaseAdmin";

interface RequestAuthOptions {
  missingToken?: () => NextResponse;
  invalidSession?: () => NextResponse;
  verifiedEmail?: { message: string; status?: number };
}

function authError(error: string, status: number): NextResponse {
  return NextResponse.json({ error }, { status });
}

// Read the token separately so routes can validate their inputs before making
// the Supabase Auth request, while still rejecting missing credentials first.
export function readRequestAuth(request: Request, options: RequestAuthOptions = {}) {
  const authorization = request.headers.get("authorization");
  const token = authorization?.startsWith("Bearer ") ? authorization.slice(7).trim() : "";
  if (!token) {
    return {
      ok: false as const,
      response: options.missingToken?.() ?? authError("Missing authorization token.", 401),
    };
  }

  return {
    ok: true as const,
    async verify() {
      const supabaseAdmin = getSupabaseAdmin();
      const { data, error } = await supabaseAdmin.auth.getUser(token);
      if (error || !data.user) {
        return {
          ok: false as const,
          response: options.invalidSession?.() ?? authError("Invalid or expired session.", 401),
        };
      }
      if (options.verifiedEmail && !data.user.email_confirmed_at) {
        return {
          ok: false as const,
          response: authError(options.verifiedEmail.message, options.verifiedEmail.status ?? 403),
        };
      }
      return { ok: true as const, user: data.user, supabaseAdmin, token };
    },
  };
}
