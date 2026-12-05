import {
  CanActivate,
  ExecutionContext,
  HttpException,
  HttpStatus,
  Injectable,
  SetMetadata,
} from "@nestjs/common";
import { Reflector } from "@nestjs/core";
import { clientIp, type HttpRequest } from "./http";

type Bucket = { count: number; resetAt: number };

export type RateRule = { name: string; limit: number; windowMs: number };

export const RATE_LIMIT_KEY = "vetsync:rate-limit";

/** Per-route limit keyed by client IP. */
export const RateLimit = (rule: RateRule) => SetMetadata(RATE_LIMIT_KEY, rule);

export const RULES = {
  login: { name: "login", limit: 20, windowMs: 10 * 60_000 },
  register: { name: "register", limit: 5, windowMs: 60 * 60_000 },
  publicRead: { name: "public-read", limit: 120, windowMs: 60_000 },
  publicBook: { name: "public-book", limit: 5, windowMs: 10 * 60_000 },
} satisfies Record<string, RateRule>;

/** Failed sign-ins allowed per email before a temporary lock. */
export const LOGIN_FAILURES = { limit: 5, windowMs: 15 * 60_000 };

/** Bookings accepted per clinic per hour from the public page. */
export const CLINIC_BOOKINGS = { limit: 30, windowMs: 60 * 60_000 };

export function tooManyRequests(retryAfterSeconds: number): HttpException {
  return new HttpException(
    { statusCode: 429, message: "too_many_requests", retryAfter: retryAfterSeconds },
    HttpStatus.TOO_MANY_REQUESTS,
  );
}

/**
 * Fixed-window counters in process memory. Good for a single API instance; several instances
 * need a shared store (Redis or a Postgres table) behind the same interface.
 */
@Injectable()
export class RateLimiter {
  private readonly buckets = new Map<string, Bucket>();

  private bucket(key: string, windowMs: number, now: number): Bucket {
    const existing = this.buckets.get(key);
    if (existing && existing.resetAt > now) {
      return existing;
    }
    const fresh = { count: 0, resetAt: now + windowMs };
    this.buckets.set(key, fresh);
    if (this.buckets.size > 10_000) {
      this.prune(now);
    }
    return fresh;
  }

  /** Counts one hit and throws 429 once the limit is exceeded. */
  hit(key: string, limit: number, windowMs: number): void {
    const now = Date.now();
    const bucket = this.bucket(key, windowMs, now);
    bucket.count += 1;
    if (bucket.count > limit) {
      throw tooManyRequests(Math.ceil((bucket.resetAt - now) / 1000));
    }
  }

  /** Throws 429 when the key already reached the limit, without counting. */
  assertOpen(key: string, limit: number): void {
    const now = Date.now();
    const bucket = this.buckets.get(key);
    if (bucket && bucket.resetAt > now && bucket.count >= limit) {
      throw tooManyRequests(Math.ceil((bucket.resetAt - now) / 1000));
    }
  }

  clear(key: string): void {
    this.buckets.delete(key);
  }

  /** Drops every counter. Tests use it between scenarios. */
  reset(): void {
    this.buckets.clear();
  }

  prune(now = Date.now()): void {
    for (const [key, bucket] of this.buckets) {
      if (bucket.resetAt <= now) {
        this.buckets.delete(key);
      }
    }
  }
}

@Injectable()
export class RateLimitGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly limiter: RateLimiter,
  ) {}

  canActivate(context: ExecutionContext): boolean {
    const rule = this.reflector.getAllAndOverride<RateRule | undefined>(RATE_LIMIT_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (rule) {
      const request = context.switchToHttp().getRequest<HttpRequest>();
      this.limiter.hit(`${rule.name}:${clientIp(request)}`, rule.limit, rule.windowMs);
    }
    return true;
  }
}
