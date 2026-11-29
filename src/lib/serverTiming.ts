export async function withServerTiming(
  handler: (mark: (stage: string) => void) => Promise<Response>
): Promise<Response> {
  const start = performance.now();
  let previous = start;
  const timings: string[] = [];
  const mark = (stage: string) => {
    const now = performance.now();
    timings.push(`${stage};dur=${(now - previous).toFixed(1)}`);
    previous = now;
  };

  const response = await handler(mark);
  timings.push(`total;dur=${(performance.now() - start).toFixed(1)}`);
  response.headers.set("Server-Timing", timings.join(", "));
  return response;
}
