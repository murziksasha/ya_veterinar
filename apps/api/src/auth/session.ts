import { createHmac, timingSafeEqual } from "crypto";
import { SESSION_COOKIE } from "@vetsync/shared";
import { secureCookies, sessionSecret } from "../config/env";

type CookieResponse = {
  setHeader(name: string, value: string): void;
};

export const SESSION_TTL_SECONDS = 60 * 60 * 24 * 7;

/** Signed cookie claims. `sid` points at a Session row, so the server can revoke it. */
export type SessionClaims = {
  sid: string;
  sub: string;
  tenantId: string;
  exp: number;
};

function sign(body: string): string {
  return createHmac("sha256", sessionSecret()).update(body).digest("base64url");
}

export function issueSession(sessionId: string, userId: string, tenantId: string, expiresAt: Date): string {
  const body = Buffer.from(
    JSON.stringify({ sid: sessionId, sub: userId, tenantId, exp: Math.floor(expiresAt.getTime() / 1000) }),
  ).toString("base64url");
  return `${body}.${sign(body)}`;
}

export function readSession(token: string | undefined): SessionClaims | undefined {
  if (!token) {
    return undefined;
  }
  const dot = token.lastIndexOf(".");
  if (dot <= 0) {
    return undefined;
  }
  const body = token.slice(0, dot);
  const actualBuf = Buffer.from(token.slice(dot + 1));
  const expectedBuf = Buffer.from(sign(body));
  if (actualBuf.length !== expectedBuf.length || !timingSafeEqual(actualBuf, expectedBuf)) {
    return undefined;
  }
  try {
    const parsed = JSON.parse(Buffer.from(body, "base64url").toString("utf8")) as Partial<SessionClaims>;
    if (
      typeof parsed.sid !== "string" ||
      typeof parsed.sub !== "string" ||
      typeof parsed.tenantId !== "string" ||
      typeof parsed.exp !== "number" ||
      parsed.exp * 1000 < Date.now()
    ) {
      return undefined;
    }
    return parsed as SessionClaims;
  } catch {
    return undefined;
  }
}

export function sessionCookieHeader(cookieHeader: string | undefined): string | undefined {
  if (!cookieHeader) {
    return undefined;
  }
  for (const part of cookieHeader.split(";")) {
    const [name, ...rest] = part.trim().split("=");
    if (name === SESSION_COOKIE) {
      return rest.join("=");
    }
  }
  return undefined;
}

function cookie(value: string, maxAge: number): string {
  const secure = secureCookies() ? "; Secure" : "";
  return `${SESSION_COOKIE}=${value}; HttpOnly; Path=/; SameSite=Lax; Max-Age=${maxAge}${secure}`;
}

export function setSessionCookie(res: CookieResponse, token: string): void {
  res.setHeader("Set-Cookie", cookie(token, SESSION_TTL_SECONDS));
}

export function clearSessionCookie(res: CookieResponse): void {
  res.setHeader("Set-Cookie", cookie("", 0));
}
