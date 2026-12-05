import { createHmac } from "crypto";
import { BadRequestException, HttpException, UnauthorizedException } from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { PERMISSIONS, SESSION_COOKIE, STAFF_ROLES, can, manageableRoles } from "@vetsync/shared";
import { requireJson } from "../src/app.setup";
import { parseCredentials, parseStaffBody, rethrowPrisma, toAuthUser } from "../src/auth/auth.service";
import { hashPassword, verifyPassword } from "../src/auth/password";
import { clearSessionCookie, issueSession, readSession, sessionCookieHeader, setSessionCookie } from "../src/auth/session";
import { buildFiscal, buildNotification, buildStudy, listAdapters } from "../src/clinic/adapters";
import {
  normalizePhone,
  optionalBool,
  optionalEmail,
  optionalInt,
  optionalNumber,
  parseDate,
  parseInstant,
  recordOf,
  requiredText,
  slugFor,
  take,
  text,
} from "../src/clinic/text";
import { clientIp, header } from "../src/common/http";
import { RateLimiter, tooManyRequests } from "../src/common/rate-limit";
import { secureCookies, sessionSecret, trustProxy, webOrigin } from "../src/config/env";
import { PrismaService } from "../src/prisma/prisma.service";

function signed(payload: unknown): string {
  const body = Buffer.from(JSON.stringify(payload)).toString("base64url");
  const mac = createHmac("sha256", process.env.SESSION_SECRET as string).update(body).digest("base64url");
  return `${body}.${mac}`;
}

function withEnv(values: Record<string, string | undefined>, fn: () => void): void {
  const saved: Record<string, string | undefined> = {};
  for (const [key, value] of Object.entries(values)) {
    saved[key] = process.env[key];
    if (value === undefined) {
      delete process.env[key];
    } else {
      process.env[key] = value;
    }
  }
  try {
    fn();
  } finally {
    for (const [key, value] of Object.entries(saved)) {
      if (value === undefined) {
        delete process.env[key];
      } else {
        process.env[key] = value;
      }
    }
  }
}

describe("configuration", () => {
  it("refuses missing, short and known weak session secrets", () => {
    withEnv({ SESSION_SECRET: undefined }, () => expect(() => sessionSecret()).toThrow("required"));
    withEnv({ SESSION_SECRET: "short" }, () => expect(() => sessionSecret()).toThrow("too weak"));
    withEnv({ SESSION_SECRET: "test-secret" }, () => expect(() => sessionSecret()).toThrow("too weak"));
    withEnv({ SESSION_SECRET: "dev-only-change-me" }, () => expect(() => sessionSecret()).toThrow("too weak"));
    withEnv({ SESSION_SECRET: "x".repeat(40) }, () => expect(sessionSecret()).toBe("x".repeat(40)));
  });

  it("parses the trust proxy setting", () => {
    withEnv({ TRUST_PROXY: undefined }, () => expect(trustProxy()).toBe("loopback, linklocal, uniquelocal"));
    withEnv({ TRUST_PROXY: "false" }, () => expect(trustProxy()).toBe(false));
    withEnv({ TRUST_PROXY: " 2 " }, () => expect(trustProxy()).toBe(2));
    withEnv({ TRUST_PROXY: "10.0.0.1, 10.0.0.2" }, () => expect(trustProxy()).toBe("10.0.0.1, 10.0.0.2"));
  });

  it("reads the web origin", () => {
    withEnv({ WEB_ORIGIN: undefined }, () => expect(webOrigin()).toBe("http://localhost:3000"));
    withEnv({ WEB_ORIGIN: "https://vet.example" }, () => expect(webOrigin()).toBe("https://vet.example"));
  });

  it("decides on secure cookies", () => {
    withEnv({ COOKIE_SECURE: "false", NODE_ENV: "production" }, () => expect(secureCookies()).toBe(false));
    withEnv({ COOKIE_SECURE: "true", NODE_ENV: "test" }, () => expect(secureCookies()).toBe(true));
    withEnv({ COOKIE_SECURE: undefined, NODE_ENV: "production" }, () => expect(secureCookies()).toBe(true));
    withEnv({ COOKIE_SECURE: undefined, NODE_ENV: "test" }, () => expect(secureCookies()).toBe(false));
  });
});

describe("sessions and passwords", () => {
  it("hashes and verifies passwords", async () => {
    const hash = await hashPassword("password1");
    expect(await verifyPassword("password1", hash)).toBe(true);
    expect(await verifyPassword("password2", hash)).toBe(false);
    expect(await verifyPassword("password1", "nope")).toBe(false);
    expect(await verifyPassword("password1", "scrypt$YQ==$YQ==")).toBe(false);
  });

  it("signs and validates session tokens", () => {
    const future = new Date(Date.now() + 60_000);
    const token = issueSession("sid", "user", "tenant", future);
    expect(readSession(token)).toMatchObject({ sid: "sid", sub: "user", tenantId: "tenant" });
    expect(readSession(undefined)).toBeUndefined();
    expect(readSession("nodot")).toBeUndefined();
    expect(readSession(`${token}x`)).toBeUndefined();
    const exp = Math.floor(future.getTime() / 1000);
    expect(readSession(signed({ sid: "s", sub: "u", tenantId: "t", exp: 1 }))).toBeUndefined();
    expect(readSession(signed({ sub: "u", tenantId: "t", exp }))).toBeUndefined();
    expect(readSession(signed({ sid: "s", sub: 1, tenantId: "t", exp }))).toBeUndefined();
    expect(readSession(signed(null))).toBeUndefined();
    const badBody = Buffer.from("not-json").toString("base64url");
    const badMac = createHmac("sha256", process.env.SESSION_SECRET as string).update(badBody).digest("base64url");
    expect(readSession(`${badBody}.${badMac}`)).toBeUndefined();
    withEnv({ SESSION_SECRET: undefined }, () => expect(() => issueSession("s", "u", "t", future)).toThrow("SESSION_SECRET"));
  });

  it("writes cookies with the right flags", () => {
    const headers: string[] = [];
    const res = { setHeader: (_name: string, value: string) => headers.push(value) };
    withEnv({ NODE_ENV: "production", COOKIE_SECURE: undefined }, () => setSessionCookie(res, "tok"));
    withEnv({ NODE_ENV: "test", COOKIE_SECURE: undefined }, () => clearSessionCookie(res));
    expect(headers[0]).toContain("Secure");
    expect(headers[0]).toContain("HttpOnly");
    expect(headers[0]).toContain("SameSite=Lax");
    expect(headers[1]).toContain("Max-Age=0");
    expect(headers[1]).not.toContain("Secure");
    expect(sessionCookieHeader(undefined)).toBeUndefined();
    expect(sessionCookieHeader("a=b")).toBeUndefined();
    expect(sessionCookieHeader(`a=b; ${SESSION_COOKIE}=abc`)).toBe("abc");
  });
});

describe("input parsing", () => {
  it("parses text, numbers, booleans and dates", () => {
    expect(recordOf(null)).toEqual({});
    expect(recordOf([1])).toEqual({});
    expect(recordOf({ a: 1 })).toEqual({ a: 1 });
    expect(text(1, 4)).toBe("");
    expect(text("  hello  ", 4)).toBe("hell");
    expect(() => requiredText("  ", 4)).toThrow(BadRequestException);
    expect(requiredText("ok", 4)).toBe("ok");
    expect(optionalInt("3", 1, 5)).toBe(3);
    expect(() => optionalInt(1.5, 0, 5)).toThrow(BadRequestException);
    expect(() => optionalInt(9, 0, 5)).toThrow(BadRequestException);
    expect(() => optionalInt(" ", 0, 5)).toThrow(BadRequestException);
    expect(optionalNumber(undefined, 0, 5)).toBeNull();
    expect(optionalNumber("", 0, 5)).toBeNull();
    expect(optionalNumber("2.5", 0, 5)).toBe(2.5);
    expect(() => optionalNumber("abc", 0, 5)).toThrow(BadRequestException);
    expect(() => optionalNumber(6, 0, 5)).toThrow(BadRequestException);
    expect(optionalBool(undefined)).toBe(false);
    expect(optionalBool(true)).toBe(true);
    expect(() => optionalBool("yes")).toThrow(BadRequestException);
    expect(parseDate(undefined, false)).toBeNull();
    expect(parseDate("", false)).toBeNull();
    expect(() => parseDate(undefined, true)).toThrow(BadRequestException);
    expect(() => parseDate(4, false)).toThrow(BadRequestException);
    expect(() => parseDate("nope", true)).toThrow(BadRequestException);
    expect(parseDate("2026-01-02T00:00:00.000Z", true)?.toISOString()).toContain("2026");
    expect(parseInstant("2026-01-02T10:00:00+02:00").toISOString()).toBe("2026-01-02T08:00:00.000Z");
    expect(() => parseInstant("2026-01-02T10:00")).toThrow(BadRequestException);
    expect(() => parseInstant(5)).toThrow(BadRequestException);
    expect(() => parseInstant("2026-99-02T10:00:00Z")).toThrow(BadRequestException);
    expect(take(undefined)).toBe(50);
    expect(take("500")).toBe(200);
    expect(take("abc")).toBe(50);
    expect(take("0")).toBe(50);
  });

  it("normalizes contacts", () => {
    expect(optionalEmail(" A@B.CD ")).toBe("a@b.cd");
    expect(optionalEmail("")).toBe("");
    expect(() => optionalEmail("nope")).toThrow(BadRequestException);
    expect(normalizePhone("+38 (067) 123-45-67")).toBe("+380671234567");
    expect(normalizePhone("067 123 45 67")).toBe("0671234567");
    expect(normalizePhone(undefined)).toBe("");
    expect(() => normalizePhone("12")).toThrow(BadRequestException);
  });

  it("builds readable slugs", () => {
    expect(slugFor("Клініка Щастя", "abc123")).toBe("klinika-shchastia-abc123");
    expect(slugFor("Green Clinic", "abcdef")).toBe("green-clinic-abcdef");
    expect(slugFor("!!!", "abcdef")).toBe("clinic-abcdef");
    expect(slugFor("Ёжик и Ъ")).toMatch(/^iozhyk-y-[0-9a-f]{6}$/);
  });

  it("validates auth payloads", () => {
    expect(() => parseCredentials(null)).toThrow(BadRequestException);
    expect(() => parseCredentials({ email: "a@b.c", password: "short" })).toThrow(BadRequestException);
    expect(() => parseCredentials({ email: "a@b.c", password: "x".repeat(201) })).toThrow(BadRequestException);
    expect(parseCredentials({ email: " A@B.C ", password: "password1" }).email).toBe("a@b.c");
    expect(() => parseStaffBody({ email: "a@b.c", password: "password1", name: "", role: "owner" })).toThrow(BadRequestException);
    expect(() => parseStaffBody({ email: "a@b.c", password: "password1", name: "Vet", role: "nope" })).toThrow(BadRequestException);
    expect(parseStaffBody({ email: "a@b.c", password: "password1", name: "Admin", role: "admin" }).role).toBe("admin");
    expect(() => toAuthUser({ id: "1", tenantId: "t", email: "a@b.c", name: "n", role: "nope" })).toThrow(UnauthorizedException);
    expect(() => rethrowPrisma(new Error("boom"))).toThrow("boom");
    const unique = new Prisma.PrismaClientKnownRequestError("dup", { code: "P2002", clientVersion: "6" });
    expect(() => rethrowPrisma(unique)).toThrow("email_taken");
  });
});

describe("permissions", () => {
  it("matches the documented matrix", () => {
    expect(STAFF_ROLES.every((role) => can(role, "read"))).toBe(true);
    expect(can("assistant", "medicalWrite")).toBe(false);
    expect(can("veterinarian", "medicalWrite")).toBe(true);
    expect(can("admin", "manageStaff")).toBe(true);
    expect(can("veterinarian", "invoiceVoid")).toBe(false);
    expect(can("owner", "auditRead")).toBe(true);
    expect(Object.values(PERMISSIONS).every((roles) => roles.includes("owner"))).toBe(true);
    expect(manageableRoles("owner")).toEqual(["owner", "admin", "veterinarian", "assistant"]);
    expect(manageableRoles("admin")).toEqual(["veterinarian", "assistant"]);
    expect(manageableRoles("assistant")).toEqual([]);
  });
});

describe("adapters", () => {
  it("prepares payloads without claiming delivery", () => {
    expect(buildFiscal("checkbox", { invoiceId: "inv", totalKop: 10 }).status).toBe("prepared");
    expect(buildFiscal("prro_ua", { invoiceId: "inv", totalKop: 10 }).payload).toContain("inv");
    for (const channel of ["telegram", "sms", "email", "push"] as const) {
      expect(buildNotification(channel, { destination: "dest", body: "hi" }).status).toBe("prepared");
    }
    expect(buildStudy("manual", { title: "x", fileName: "a.dcm" }).status).toBe("stored");
    expect(buildStudy("generic_analyzer", { title: "x", fileName: "" }).provider).toBe("generic_analyzer");
    expect(listAdapters()).toHaveLength(8);
  });
});

describe("rate limiter", () => {
  it("counts, blocks, clears and prunes", () => {
    const limiter = new RateLimiter();
    limiter.hit("k", 2, 60_000);
    limiter.hit("k", 2, 60_000);
    expect(() => limiter.hit("k", 2, 60_000)).toThrow(HttpException);
    expect(() => limiter.assertOpen("k", 2)).toThrow(HttpException);
    limiter.assertOpen("other", 2);
    limiter.clear("k");
    limiter.assertOpen("k", 2);
    limiter.hit("short", 1, -1);
    limiter.hit("short", 1, 60_000);
    limiter.prune(Date.now() + 120_000);
    limiter.assertOpen("short", 1);
    for (let i = 0; i <= 10_001; i += 1) {
      limiter.hit(`bulk${i}`, 1, -1);
    }
    limiter.prune();
    limiter.reset();
    const error = tooManyRequests(7);
    expect(error.getStatus()).toBe(429);
    expect(error.getResponse()).toMatchObject({ message: "too_many_requests", retryAfter: 7 });
  });
});

describe("http helpers", () => {
  it("reads the client address and headers", () => {
    expect(clientIp({ method: "GET", headers: {} })).toBe("unknown");
    expect(clientIp({ method: "GET", ip: "1.2.3.4", headers: {} })).toBe("1.2.3.4");
    expect(header({ method: "GET", headers: { a: ["1", "2"] } }, "a")).toBe("1,2");
    expect(header({ method: "GET", headers: {} }, "a")).toBe("");
  });

  it("allows only JSON bodies on writes", () => {
    const run = (method: string, headers: Record<string, string>) => {
      let status = 0;
      let passed = false;
      requireJson(
        { method, headers },
        { status: (code: number) => ({ json: () => void (status = code) }) },
        () => void (passed = true),
      );
      return passed ? "next" : status;
    };
    expect(run("GET", {})).toBe("next");
    expect(run("POST", {})).toBe("next");
    expect(run("POST", { "content-length": "4", "content-type": "application/json; charset=utf-8" })).toBe("next");
    expect(run("POST", { "content-length": "4", "content-type": "text/plain" })).toBe(415);
    expect(run("PATCH", { "transfer-encoding": "chunked" })).toBe(415);
    expect(run("GET", { "content-length": "4", "content-type": "text/plain" })).toBe("next");
  });
});

describe("database", () => {
  it("reports database health", async () => {
    const prisma = new PrismaService();
    await prisma.onModuleInit();
    expect(await prisma.ping()).toBe("up");
    await prisma.onModuleDestroy();
    const down = new PrismaService();
    (down as unknown as { $queryRaw: () => Promise<unknown> }).$queryRaw = () => Promise.reject(new Error("down"));
    expect(await down.ping()).toBe("down");
  });
});
