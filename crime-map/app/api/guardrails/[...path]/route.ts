import { allowed, fromOwnPage } from "@/lib/engine";

/** The demo's own port, so that a Guardrails server on real cameras (port 8000) is never reachable from here. */
const ENGINE = "http://127.0.0.1:8010";

async function forward(request: Request, { params }: { params: Promise<{ path: string[] }> }) {
  const { path } = await params;
  if (!fromOwnPage(request.method, request.headers.get("host"), request.headers.get("origin"))) {
    return Response.json({ error: "Only available on this computer." }, { status: 403 });
  }
  if (!allowed(request.method, path)) return Response.json({ error: "Not found" }, { status: 404 });
  const body = request.method === "POST" ? await request.text() : undefined;
  if (body && body.length > 10_000) return Response.json({ error: "Too long" }, { status: 413 });
  try {
    const answer = await fetch(`${ENGINE}/${path.map(encodeURIComponent).join("/")}${new URL(request.url).search}`, {
      method: request.method,
      cache: "no-store",
      ...(body ? { body, headers: { "Content-Type": "application/json" } } : {}),
      signal: AbortSignal.timeout(path[0] === "witness" ? 70_000 : 20_000),
    });
    return new Response(answer.body, {
      status: answer.status,
      headers: { "Content-Type": answer.headers.get("content-type") ?? "application/octet-stream", "Cache-Control": "no-store" },
    });
  } catch {
    return Response.json({ error: "The camera engine is not running." }, { status: 503 });
  }
}

export { forward as GET, forward as POST };
