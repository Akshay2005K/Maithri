import { updateMatch } from "@/lib/matchActionServer";

export function POST(request: Request) {
  return updateMatch(request);
}
