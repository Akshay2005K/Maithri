import { orderStatus } from "@/lib/paymentOrderServer";

export function GET(request: Request) {
  return orderStatus(request, false);
}

export function POST(request: Request) {
  return orderStatus(request, true);
}