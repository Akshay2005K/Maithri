import { readRequestAuth } from "@/lib/requestAuth";
import { NextResponse } from "next/server";
import { removeAllProfileMedia } from "@/lib/profileMediaServer";

// Server-only API route to permanently delete the authenticated user.
// Uses SUPABASE_SERVICE_ROLE_KEY because deleting a row from auth.users
// requires admin privileges that must never exist in browser code.
// ON DELETE CASCADE on profiles -> matches -> messages -> reports_blocks cleans up all user rows.
export async function POST(request: Request) {
  try {
    const credentials = readRequestAuth(request);
    if (!credentials.ok) return credentials.response;

    const auth = await credentials.verify();
    if (!auth.ok) return auth.response;
    const { user, supabaseAdmin } = auth;

    await removeAllProfileMedia(supabaseAdmin, user.id);
    const { error: deleteError } = await supabaseAdmin.auth.admin.deleteUser(
      user.id
    );

    if (deleteError) {
      return NextResponse.json(
        { error: deleteError.message },
        { status: 500 }
      );
    }

    return NextResponse.json({ ok: true });
  } catch (err) {
    return NextResponse.json(
      {
        error:
          err instanceof Error ? err.message : "Failed to delete account.",
      },
      { status: 500 }
    );
  }
}
