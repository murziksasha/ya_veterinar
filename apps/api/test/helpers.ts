import type { INestApplication } from "@nestjs/common";
import type { NestExpressApplication } from "@nestjs/platform-express";
import { Test } from "@nestjs/testing";
import { PrismaClient } from "@prisma/client";
import request from "supertest";
import { AppModule } from "../src/app.module";
import { configureApp } from "../src/app.setup";
import { RateLimiter } from "../src/common/rate-limit";

export type Role = "owner" | "admin" | "veterinarian" | "assistant";

let ipCounter = 1;

/** A fresh client address per scenario keeps rate limits from leaking between tests. */
export function nextIp(): string {
  ipCounter += 1;
  return `198.18.${(ipCounter >> 8) & 255}.${ipCounter & 255}`;
}

export async function createApp(): Promise<INestApplication> {
  const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
  const app = moduleRef.createNestApplication<NestExpressApplication>({ bodyParser: false });
  configureApp(app);
  await app.init();
  return app;
}

export function resetLimits(app: INestApplication): void {
  app.get(RateLimiter).reset();
}

export const stamp = `${Date.now()}${Math.floor(Math.random() * 1000)}`;

let emailCounter = 0;
export function email(prefix: string): string {
  emailCounter += 1;
  return `${prefix}-${stamp}-${emailCounter}@example.com`;
}

/** Thin client bound to a session cookie and a client IP. */
export class Session {
  constructor(
    readonly app: INestApplication,
    readonly cookie: string,
    readonly user: { id: string; tenantId: string; role: Role; email: string },
    readonly ip = nextIp(),
  ) {}

  private http() {
    return request(this.app.getHttpServer());
  }

  get(url: string) {
    return this.http().get(url).set("Cookie", this.cookie).set("X-Forwarded-For", this.ip);
  }

  post(url: string, body?: object) {
    const req = this.http().post(url).set("Cookie", this.cookie).set("X-Forwarded-For", this.ip);
    return body ? req.send(body) : req;
  }

  patch(url: string, body: object) {
    return this.http().patch(url).set("Cookie", this.cookie).set("X-Forwarded-For", this.ip).send(body);
  }

  delete(url: string) {
    return this.http().delete(url).set("Cookie", this.cookie).set("X-Forwarded-For", this.ip);
  }
}

function cookieOf(response: request.Response): string {
  const raw = response.get("set-cookie") as unknown as string[];
  return raw[0].split(";")[0];
}

export async function registerClinic(app: INestApplication, clinicName = "Test Clinic"): Promise<Session> {
  const address = email("owner");
  const response = await request(app.getHttpServer())
    .post("/auth/register")
    .set("X-Forwarded-For", nextIp())
    .send({ clinicName, name: "Owner", email: address, password: "password1" });
  if (response.status !== 201) {
    throw new Error(`register failed: ${response.status} ${JSON.stringify(response.body)}`);
  }
  return new Session(app, cookieOf(response), response.body);
}

export async function login(app: INestApplication, address: string, password = "password1"): Promise<Session> {
  const response = await request(app.getHttpServer())
    .post("/auth/login")
    .set("X-Forwarded-For", nextIp())
    .send({ email: address, password });
  if (response.status !== 200) {
    throw new Error(`login failed: ${response.status}`);
  }
  return new Session(app, cookieOf(response), response.body);
}

export async function addStaff(owner: Session, role: Role): Promise<Session> {
  const address = email(role);
  const created = await owner.post("/staff", { name: `Staff ${role}`, email: address, password: "password1", role });
  if (created.status !== 201) {
    throw new Error(`staff create failed: ${created.status} ${JSON.stringify(created.body)}`);
  }
  return login(owner.app, address);
}

/** ISO instant `days` from now at a fixed minute, so tests avoid collisions. */
export function at(days: number, hour = 10, minute = 0): string {
  const date = new Date();
  date.setUTCDate(date.getUTCDate() + days);
  date.setUTCHours(hour, minute, 0, 0);
  return date.toISOString();
}

export function plusMinutes(iso: string, minutes: number): string {
  return new Date(new Date(iso).getTime() + minutes * 60_000).toISOString();
}

export async function seedPatient(session: Session, name = "Барсик"): Promise<{ clientId: string; patientId: string }> {
  const client = await session.post("/clients", { name: `Owner of ${name}`, phone: "+380671234567" });
  const patient = await session.post("/patients", { clientId: client.body.id, name, species: "cat" });
  return { clientId: client.body.id, patientId: patient.body.id };
}

export async function withOwner<T>(fn: (prisma: PrismaClient) => Promise<T>): Promise<T> {
  const prisma = new PrismaClient({ datasources: { db: { url: process.env.DIRECT_URL } } });
  try {
    return await fn(prisma);
  } finally {
    await prisma.$disconnect();
  }
}

/** Test-only lookups through the owner connection (a superuser locally, so RLS does not apply). */
export function clinicSlug(tenantId: string): Promise<string> {
  return withOwner(async (prisma) => {
    const rows = await prisma.$queryRaw<Array<{ slug: string }>>`SELECT slug FROM "Tenant" WHERE id = ${tenantId}`;
    return rows[0].slug;
  });
}

