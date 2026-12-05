import { orderStatus } from "@/lib/paymentOrderServer";

export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  return orderStatus(request, true, id);
}
