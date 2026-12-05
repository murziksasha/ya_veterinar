import type { INestApplication } from "@nestjs/common";
import { PrismaClient } from "@prisma/client";
import { SESSION_COOKIE } from "@vetsync/shared";
import request from "supertest";
import { issueSession } from "../src/auth/session";
import { LOGIN_FAILURES, RULES } from "../src/common/rate-limit";
import {
  addStaff,
  at,
  createApp,
  email,
  login,
  nextIp,
  plusMinutes,
  registerClinic,
  resetLimits,
  seedPatient,
  clinicSlug,
  withOwner,
} from "./helpers";

describe("security", () => {
  let app: INestApplication;
  const http = () => request(app.getHttpServer());

  beforeAll(async () => {
    app = await createApp();
  });

  afterAll(async () => {
    await app.close();
  });

  beforeEach(() => resetLimits(app));

  describe("transport hardening", () => {
    it("sends security headers and hides the framework", async () => {
      const response = await http().get("/health");
      expect(response.body).toEqual({ status: "ok", database: "up" });
      expect(response.headers["x-powered-by"]).toBeUndefined();
      expect(response.headers["content-security-policy"]).toContain("default-src 'self'");
      expect(response.headers["x-content-type-options"]).toBe("nosniff");
      expect(response.headers["strict-transport-security"]).toBeDefined();
    });

    it("accepts only JSON bodies on writes", async () => {
      const owner = await registerClinic(app);
      const form = await owner.post("/clients").type("form").send("name=Form");
      expect(form.status).toBe(415);
      expect(form.body.message).toBe("unsupported_media_type");
      const plain = await owner.post("/clients").set("Content-Type", "text/plain").send("name");
      expect(plain.status).toBe(415);
      expect((await owner.post("/clients", { name: "Json" })).status).toBe(201);
      expect((await owner.post("/auth/logout-all")).status).toBe(200);
    });

    it("rejects oversized bodies", async () => {
      const owner = await registerClinic(app);
      const response = await owner.post("/clients", { name: "x".repeat(200_000) });
      expect(response.status).toBe(413);
    });
  });

  describe("subscriptions are gone", () => {
    it("has no billing subscription routes and no plan fields", async () => {
      const owner = await registerClinic(app);
      expect((await owner.get("/billing/subscription")).status).toBe(404);
      expect((await owner.post("/billing/subscription", { plan: "pro", provider: "stripe" })).status).toBe(404);
      const me = await owner.get("/auth/me");
      expect(Object.keys(me.body).sort()).toEqual(["email", "id", "name", "role", "tenantId"]);
      const slug = await clinicSlug(owner.user.tenantId);
      const clinic = await http().get(`/public/clinics/${slug}`).set("X-Forwarded-For", nextIp());
      expect(clinic.body).toEqual({ name: "Test Clinic", slug });
    });
  });

  describe("sessions", () => {
    it("revokes the session on logout and rejects forged or tampered cookies", async () => {
      const owner = await registerClinic(app);
      expect((await owner.get("/auth/me")).status).toBe(200);
      const logout = await owner.post("/auth/logout");
      expect(logout.status).toBe(200);
      expect(logout.get("set-cookie")?.[0]).toContain("Max-Age=0");
      expect((await owner.get("/auth/me")).status).toBe(401);
      expect((await http().post("/auth/logout")).status).toBe(200);

      const forged = issueSession("missing-session", owner.user.id, owner.user.tenantId, new Date(Date.now() + 60_000));
      expect((await http().get("/auth/me").set("Cookie", `${SESSION_COOKIE}=${forged}`)).status).toBe(401);
      expect((await http().get("/auth/me").set("Cookie", `${SESSION_COOKIE}=bad.token`)).status).toBe(401);
      expect((await http().get("/auth/me")).status).toBe(401);
    });

    it("signs out every device", async () => {
      const owner = await registerClinic(app);
      const second = await login(app, owner.user.email);
      expect((await second.post("/auth/logout-all")).status).toBe(200);
      expect((await owner.get("/auth/me")).status).toBe(401);
      expect((await second.get("/auth/me")).status).toBe(401);
    });

    it("rejects a session that belongs to another user or has expired", async () => {
      const owner = await registerClinic(app);
      const vet = await addStaff(owner, "veterinarian");
      const sid = await latestSession(vet.user.id);
      const mixed = issueSession(sid, owner.user.id, owner.user.tenantId, new Date(Date.now() + 60_000));
      expect((await http().get("/auth/me").set("Cookie", `${SESSION_COOKIE}=${mixed}`)).status).toBe(401);
      await expireSessions(vet.user.id);
      expect((await vet.get("/auth/me")).status).toBe(401);
    });

    it("drops sessions of removed staff", async () => {
      const owner = await registerClinic(app);
      const vet = await addStaff(owner, "veterinarian");
      expect((await vet.get("/clients")).status).toBe(200);
      expect((await owner.delete(`/staff/${vet.user.id}`)).status).toBe(200);
      expect((await vet.get("/clients")).status).toBe(401);
    });
  });

  describe("rate limits", () => {
    it("limits sign-in attempts per IP", async () => {
      const ip = nextIp();
      const statuses: number[] = [];
      for (let i = 0; i <= RULES.login.limit; i += 1) {
        const response = await http()
          .post("/auth/login")
          .set("X-Forwarded-For", ip)
          .send({ email: email(`nobody${i}`), password: "password1" });
        statuses.push(response.status);
      }
      expect(statuses.slice(0, RULES.login.limit).every((code) => code === 401)).toBe(true);
      const last = await http().post("/auth/login").set("X-Forwarded-For", ip).send({ email: "x@y.z", password: "password1" });
      expect(last.status).toBe(429);
      expect(last.body.message).toBe("too_many_requests");
      expect(last.body.retryAfter).toBeGreaterThan(0);
      const other = await http().post("/auth/login").set("X-Forwarded-For", nextIp()).send({ email: "x@y.z", password: "password1" });
      expect(other.status).toBe(401);
    });

    it("locks an account after repeated wrong passwords, even from many IPs", async () => {
      const owner = await registerClinic(app);
      for (let i = 0; i < LOGIN_FAILURES.limit; i += 1) {
        const response = await http()
          .post("/auth/login")
          .set("X-Forwarded-For", nextIp())
          .send({ email: owner.user.email, password: "wrong-password" });
        expect(response.status).toBe(401);
      }
      const locked = await http()
        .post("/auth/login")
        .set("X-Forwarded-For", nextIp())
        .send({ email: owner.user.email, password: "password1" });
      expect(locked.status).toBe(429);
      resetLimits(app);
      const ok = await http().post("/auth/login").set("X-Forwarded-For", nextIp()).send({ email: owner.user.email, password: "password1" });
      expect(ok.status).toBe(200);
    });

    it("clears the failure counter after a successful sign-in", async () => {
      const owner = await registerClinic(app);
      for (let i = 0; i < LOGIN_FAILURES.limit - 1; i += 1) {
        await http().post("/auth/login").set("X-Forwarded-For", nextIp()).send({ email: owner.user.email, password: "wrong-password" });
      }
      expect((await http().post("/auth/login").set("X-Forwarded-For", nextIp()).send({ email: owner.user.email, password: "password1" })).status).toBe(200);
      expect((await http().post("/auth/login").set("X-Forwarded-For", nextIp()).send({ email: owner.user.email, password: "wrong-password" })).status).toBe(401);
      expect((await http().post("/auth/login").set("X-Forwarded-For", nextIp()).send({ email: owner.user.email, password: "password1" })).status).toBe(200);
    });

    it("limits registrations per IP", async () => {
      const ip = nextIp();
      for (let i = 0; i < RULES.register.limit; i += 1) {
        const response = await http()
          .post("/auth/register")
          .set("X-Forwarded-For", ip)
          .send({ clinicName: "Spam", name: "S", email: email("spam"), password: "password1" });
        expect(response.status).toBe(201);
      }
      const blocked = await http()
        .post("/auth/register")
        .set("X-Forwarded-For", ip)
        .send({ clinicName: "Spam", name: "S", email: email("spam"), password: "password1" });
      expect(blocked.status).toBe(429);
    });

    it("limits public bookings per IP and per clinic", async () => {
      const owner = await registerClinic(app);
      const slug = await clinicSlug(owner.user.tenantId);
      const ip = nextIp();
      const book = (address: string, day: number, phone = "0671112233") =>
        http()
          .post(`/public/clinics/${slug}/appointments`)
          .set("X-Forwarded-For", address)
          .send({ ownerName: "Петро", phone, petName: `Pet${day}`, species: "dog", start: at(day, 9) });
      for (let i = 0; i < RULES.publicBook.limit; i += 1) {
        expect((await book(ip, 2 + i)).status).toBe(201);
      }
      expect((await book(ip, 20)).status).toBe(429);

      resetLimits(app);
      const statuses: number[] = [];
      for (let i = 0; i < 31; i += 1) {
        statuses.push((await book(nextIp(), 30 + i, `06700000${String(i).padStart(2, "0")}`)).status);
      }
      expect(statuses.filter((code) => code === 201)).toHaveLength(30);
      expect(statuses[30]).toBe(429);
    });

    it("uses the forwarded client address only through trusted proxies", async () => {
      const ip = nextIp();
      for (let i = 0; i < RULES.login.limit; i += 1) {
        await http().post("/auth/login").set("X-Forwarded-For", `1.2.3.4, ${ip}`).send({ email: "a@b.cd", password: "password1" });
      }
      // A spoofed left-most entry does not give a fresh bucket: the right-most untrusted hop counts.
      const spoofed = await http().post("/auth/login").set("X-Forwarded-For", `9.9.9.9, ${ip}`).send({ email: "a@b.cd", password: "password1" });
      expect(spoofed.status).toBe(429);
    });
  });

  describe("tenant isolation", () => {
    it("hides every resource of another clinic", async () => {
      const a = await registerClinic(app, "Clinic A");
      const b = await registerClinic(app, "Clinic B");
      const { clientId, patientId } = await seedPatient(a);
      const item = await a.post("/inventory", { name: "Vaccine", unit: "dose", threshold: 1 });
      const invoice = await a.post("/invoices", { clientId, lines: [{ description: "Visit", qty: 1, unitKop: 50000 }] });
      const appointment = await a.post("/appointments", { patientId, start: at(3), end: plusMinutes(at(3), 30) });
      const note = await a.post("/notifications", { channel: "sms", destination: "+380671234567", body: "Hi" });

      expect((await b.get(`/clients/${clientId}`)).status).toBe(404);
      expect((await b.get(`/patients/${patientId}`)).status).toBe(404);
      expect((await b.patch(`/clients/${clientId}`, { name: "Hijack" })).status).toBe(404);
      expect((await b.delete(`/patients/${patientId}`)).status).toBe(404);
      expect((await b.post(`/patients/${patientId}/records`, { complaint: "x" })).status).toBe(404);
      expect((await b.post("/patients", { clientId, name: "Cross", species: "cat" })).status).toBe(404);
      expect((await b.post(`/inventory/${item.body.id}/movements`, { delta: 1 })).status).toBe(404);
      expect((await b.post(`/invoices/${invoice.body.id}/pay`, { method: "cash" })).status).toBe(404);
      expect((await b.post("/invoices", { clientId, lines: [{ description: "x", qty: 1, unitKop: 1 }] })).status).toBe(404);
      expect((await b.patch(`/appointments/${appointment.body.id}`, { status: "cancelled" })).status).toBe(404);
      expect((await b.post("/appointments", { patientId, start: at(4), end: plusMinutes(at(4), 30) })).status).toBe(404);
      expect((await b.post("/appointments", { patientId: (await seedPatient(b)).patientId, staffId: a.user.id, start: at(4), end: plusMinutes(at(4), 30) })).status).toBe(404);
      expect((await b.post(`/notifications/${note.body.id}/dispatch`)).status).toBe(404);
      expect((await b.delete(`/staff/${a.user.id}`)).status).toBe(404);
      expect((await b.get("/clients")).body.map((row: { id: string }) => row.id)).not.toContain(clientId);
      expect((await b.get("/staff")).body).toHaveLength(1);
    });

    it("cannot be bypassed from the application database role", async () => {
      const a = await registerClinic(app, "Clinic SQL A");
      await seedPatient(a);
      const prisma = new PrismaClient();
      try {
        const leaked = await prisma.$transaction(async (tx) => {
          await tx.$executeRaw`SELECT set_config('app.bypass_rls', 'on', true)`;
          return tx.$queryRaw<Array<{ count: bigint }>>`SELECT count(*) AS count FROM "Client"`;
        });
        expect(Number(leaked[0].count)).toBe(0);
        const scoped = await prisma.$transaction(async (tx) => {
          await tx.$executeRaw`SELECT set_config('app.tenant_id', ${a.user.tenantId}, true)`;
          return tx.$queryRaw<Array<{ tenantId: string }>>`SELECT DISTINCT "tenantId" FROM "Client"`;
        });
        expect(scoped).toEqual([{ tenantId: a.user.tenantId }]);
        const sessions = await prisma.$queryRaw<Array<{ count: bigint }>>`SELECT count(*) AS count FROM "Session"`;
        expect(Number(sessions[0].count)).toBe(0);
        await expect(
          prisma.$transaction(async (tx) => {
            await tx.$executeRaw`SELECT set_config('app.tenant_id', ${a.user.tenantId}, true)`;
            await tx.$executeRaw`UPDATE "AuditLog" SET action = 'tampered'`;
          }),
        ).rejects.toThrow();
      } finally {
        await prisma.$disconnect();
      }
    });
  });
});

function latestSession(userId: string): Promise<string> {
  return withOwner(async (prisma) => {
    const rows = await prisma.$queryRaw<Array<{ id: string }>>`
      SELECT id FROM "Session" WHERE "userId" = ${userId} ORDER BY "createdAt" DESC LIMIT 1
    `;
    return rows[0].id;
  });
}

function expireSessions(userId: string): Promise<number> {
  return withOwner((prisma) =>
    prisma.$executeRaw`UPDATE "Session" SET "expiresAt" = now() - interval '1 minute' WHERE "userId" = ${userId}`,
  );
}
