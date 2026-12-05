/** Values that ship in examples or older compose files. A deployment must never use them. */
const KNOWN_WEAK_SECRETS = new Set([
  "dev-only-change-me",
  "change-me",
  "changeme",
  "secret",
  "session-secret",
  "test-secret",
]);

export const MIN_SECRET_LENGTH = 32;

/** Returns the session signing key, or throws when it is missing or weak. */
export function sessionSecret(): string {
  const value = process.env.SESSION_SECRET;
  if (!value) {
    throw new Error("SESSION_SECRET is required. Generate one with: openssl rand -base64 48");
  }
  if (value.length < MIN_SECRET_LENGTH || KNOWN_WEAK_SECRETS.has(value)) {
    throw new Error(
      `SESSION_SECRET is too weak. Use at least ${MIN_SECRET_LENGTH} random characters (openssl rand -base64 48).`,
    );
  }
  return value;
}

/**
 * Express "trust proxy" setting. The default trusts loopback and private networks, which covers
 * the Next.js proxy on the same host or in the same Docker network. Set TRUST_PROXY to a hop count
 * or a list of addresses behind a public load balancer.
 */
export function trustProxy(): string | number | boolean {
  const raw = process.env.TRUST_PROXY?.trim();
  if (!raw) {
    return "loopback, linklocal, uniquelocal";
  }
  if (raw === "false") {
    return false;
  }
  if (/^\d+$/.test(raw)) {
    return Number(raw);
  }
  return raw;
}

/** Browser origin allowed by CORS (the web app). */
export function webOrigin(): string {
  return process.env.WEB_ORIGIN || "http://localhost:3000";
}

/** Secure cookies in production unless COOKIE_SECURE=false (plain-HTTP intranet installs). */
export function secureCookies(): boolean {
  if (process.env.COOKIE_SECURE === "false") {
    return false;
  }
  return process.env.COOKIE_SECURE === "true" || process.env.NODE_ENV === "production";
}
