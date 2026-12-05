import { readModeration } from "@/lib/moderationApiServer";

export async function GET(request: Request, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  return readModeration(request, id);
}
