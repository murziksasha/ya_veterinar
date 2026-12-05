import { SESSION_COOKIE } from "@vetsync/shared";
import { NextResponse, type NextRequest } from "next/server";

type RouteContext = { params: Promise<{ path: string[] }> };

const MUTATING = new Set(["POST", "PUT", "PATCH", "DELETE"]);
const TIMEOUT_MS = 15_000;

function target(): string {
  return (process.env.API_PROXY_TARGET ?? "http://localhost:4000").replace(/\/$/, "");
}

/** Only the session cookie travels to the API. */
function sessionCookie(request: NextRequest): string | undefined {
  const value = request.cookies.get(SESSION_COOKIE)?.value;
  return value ? `${SESSION_COOKIE}=${value}` : undefined;
}

/**
 * Same-origin check for writes. Browsers always send Origin on cross-site POST/PATCH/DELETE, so a
 * mismatch means another site tried to use the visitor's session.
 */
function sameOrigin(request: NextRequest): boolean {
  const origin = request.headers.get("origin");
  if (!origin) {
    return true;
  }
  const allowed = new Set((process.env.WEB_ORIGIN ?? "").split(",").map((value) => value.trim()).filter(Boolean));
  const host = request.headers.get("x-forwarded-host") ?? request.headers.get("host");
  try {
    const parsed = new URL(origin);
    return allowed.has(parsed.origin) || parsed.host === host;
  } catch {
    return false;
  }
}

/**
 * The client address for API rate limits. Next only adds the socket address when the header is
 * missing, so with TRUSTED_PROXY_HOPS reverse proxies in front (default 1) the address they added
 * sits that many entries from the right.
 */
function forwardedFor(request: NextRequest): string | undefined {
  const chain = (request.headers.get("x-forwarded-for") ?? "")
    .split(",")
    .map((value) => value.trim())
    .filter(Boolean);
  if (chain.length === 0) {
    return undefined;
  }
  const hops = Math.max(1, Number(process.env.TRUSTED_PROXY_HOPS ?? 1) || 1);
  return chain[Math.max(0, chain.length - hops)];
}

async function proxy(request: NextRequest, context: RouteContext): Promise<NextResponse> {
  if (MUTATING.has(request.method) && !sameOrigin(request)) {
    return NextResponse.json({ statusCode: 403, message: "forbidden" }, { status: 403 });
  }
  const { path } = await context.params;
  const url = new URL(`${target()}/${path.map(encodeURIComponent).join("/")}`);
  url.search = request.nextUrl.search;

  const headers = new Headers();
  const contentType = request.headers.get("content-type");
  if (contentType) {
    headers.set("content-type", contentType);
  }
  const cookie = sessionCookie(request);
  if (cookie) {
    headers.set("cookie", cookie);
  }
  const client = forwardedFor(request);
  if (client) {
    headers.set("x-forwarded-for", client);
  }
  const agent = request.headers.get("user-agent");
  if (agent) {
    headers.set("user-agent", agent);
  }

  const hasBody = request.method !== "GET" && request.method !== "HEAD";
  let upstream: Response;
  try {
    upstream = await fetch(url, {
      method: request.method,
      headers,
      body: hasBody ? await request.arrayBuffer() : undefined,
      redirect: "manual",
      cache: "no-store",
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch {
    return NextResponse.json({ statusCode: 502, message: "network" }, { status: 502 });
  }

  const responseHeaders = new Headers({ "cache-control": "no-store" });
  for (const name of ["content-type", "retry-after"]) {
    const value = upstream.headers.get(name);
    if (value) {
      responseHeaders.set(name, value);
    }
  }
  for (const value of upstream.headers.getSetCookie()) {
    responseHeaders.append("set-cookie", value);
  }

  return new NextResponse(upstream.status === 204 ? null : await upstream.arrayBuffer(), {
    status: upstream.status,
    headers: responseHeaders,
  });
}

export const GET = proxy;
export const POST = proxy;
export const PUT = proxy;
export const PATCH = proxy;
export const DELETE = proxy;
