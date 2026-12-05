import { createModerationDecision } from "@/lib/moderationApiServer";

export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  return createModerationDecision(request, id);
}
