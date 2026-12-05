import { apiControls } from "@/lib/apiControls";
import { NextResponse } from "next/server";

// Public controls describe how to start a workflow. Each target checks its
// own permissions and the current state of the resource on every request.
export function GET() {
  return NextResponse.json({
    links: { self: "/api", health: "/api/health" },
    actions: apiControls,
  }, { headers: { "Cache-Control": "public, max-age=300" } });
}
