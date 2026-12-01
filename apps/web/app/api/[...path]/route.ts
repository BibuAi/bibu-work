import type { NextRequest } from "next/server";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const CORE_URL = (process.env.CORE_URL ?? "http://localhost:4000").replace(/\/+$/, "");
const HOP = new Set(["connection", "keep-alive", "transfer-encoding", "upgrade", "host", "content-length", "accept-encoding"]);

async function proxy(req: NextRequest): Promise<Response> {
  const url = new URL(req.url);
  const target = `${CORE_URL}${url.pathname}${url.search}`;
  const headers = new Headers();
  req.headers.forEach((v, k) => {
    if (!HOP.has(k.toLowerCase())) headers.set(k, v);
  });
  headers.set("x-forwarded-host", req.headers.get("host") ?? url.host);
  headers.set("x-forwarded-proto", url.protocol.replace(":", ""));
  const hasBody = !["GET", "HEAD"].includes(req.method);
  // Uploads stream through. Everything else is buffered: some Node versions want to resend the
  // body on a 401 and then fail with "expected non-null body source" for a stream.
  const streamed = hasBody && (req.headers.get("content-type") ?? "").startsWith("multipart/");
  const init: RequestInit & { duplex?: "half" } = {
    method: req.method,
    headers,
    body: !hasBody ? undefined : streamed ? req.body : await req.arrayBuffer(),
    redirect: "manual",
    signal: req.signal,
  };
  if (streamed) init.duplex = "half";
  let res: Response;
  try {
    res = await fetch(target, init);
  } catch {
    return Response.json({ error: "Core nicht erreichbar" }, { status: 502 });
  }
  const out = new Headers();
  res.headers.forEach((v, k) => {
    if (!HOP.has(k.toLowerCase()) && k.toLowerCase() !== "set-cookie" && k.toLowerCase() !== "content-encoding") out.set(k, v);
  });
  for (const c of res.headers.getSetCookie()) out.append("set-cookie", c);
  if (res.headers.get("content-type")?.includes("text/event-stream")) {
    out.set("cache-control", "no-cache, no-transform");
    out.set("x-accel-buffering", "no");
  }
  return new Response(res.body, { status: res.status, statusText: res.statusText, headers: out });
}

export const GET = proxy;
export const POST = proxy;
export const PUT = proxy;
export const PATCH = proxy;
export const DELETE = proxy;
