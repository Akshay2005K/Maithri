import { createModerationDecision, readModeration } from "@/lib/moderationApiServer";

export function GET(request: Request) {
  return readModeration(request);
}

export function POST(request: Request) {
  return createModerationDecision(request);
}
