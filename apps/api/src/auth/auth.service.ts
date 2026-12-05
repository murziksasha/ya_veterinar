import { BadRequestException, ConflictException, Injectable, UnauthorizedException } from "@nestjs/common";
import type { AuthUser, PublicClinicDto, StaffRole } from "@vetsync/shared";
import { isStaffRole } from "@vetsync/shared";
import { Prisma, type StaffRole as PrismaStaffRole } from "@prisma/client";
import { randomUUID } from "crypto";
import { LOGIN_FAILURES, RateLimiter } from "../common/rate-limit";
import { recordOf, slugFor } from "../clinic/text";
import { PrismaService } from "../prisma/prisma.service";
import { hashPassword, verifyPassword } from "./password";
import { SESSION_TTL_SECONDS, issueSession, type SessionClaims } from "./session";

type LoginRow = {
  id: string;
  tenantId: string;
  email: string;
  name: string;
  passwordHash: string;
  role: PrismaStaffRole;
};

export type SessionMeta = { ip: string; userAgent: string };

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function clean(value: unknown, max: number): string {
  return typeof value === "string" ? value.trim().slice(0, max) : "";
}

export function parseCredentials(body: unknown): { email: string; password: string } {
  const record = recordOf(body);
  const email = clean(record.email, 200).toLowerCase();
  const password = typeof record.password === "string" ? record.password : "";
  if (!EMAIL.test(email) || password.length < 8 || password.length > 200) {
    throw new BadRequestException("invalid_input");
  }
  return { email, password };
}

@Injectable()
export class AuthService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly limiter: RateLimiter,
  ) {}

  async register(body: unknown, meta: SessionMeta): Promise<{ user: AuthUser; token: string }> {
    const record = recordOf(body);
    const clinicName = clean(record.clinicName, 120);
    const name = clean(record.name, 120);
    const { email, password } = parseCredentials(body);
    if (!clinicName || !name) {
      throw new BadRequestException("invalid_input");
    }

    const tenantId = randomUUID();
    const passwordHash = await hashPassword(password);
    try {
      return await this.prisma.$transaction(async (tx) => {
        await tx.$executeRaw`SELECT set_config('app.tenant_id', ${tenantId}, true)`;
        await tx.tenant.create({ data: { id: tenantId, name: clinicName, slug: slugFor(clinicName) } });
        const user = await tx.user.create({
          data: { tenantId, email, name, passwordHash, role: "owner" },
        });
        const token = await this.openSession(tx, user.id, tenantId, meta);
        return { user: toAuthUser(user), token };
      });
    } catch (error) {
      rethrowPrisma(error);
    }
  }

  clinic(actor: AuthUser): Promise<PublicClinicDto> {
    return this.prisma.withTenant(actor.tenantId, async (tx) => {
      const tenant = await tx.tenant.findUniqueOrThrow({ where: { id: actor.tenantId }, select: { name: true, slug: true } });
      return tenant;
    });
  }

  async login(body: unknown, meta: SessionMeta): Promise<{ user: AuthUser; token: string }> {
    const { email, password } = parseCredentials(body);
    const failuresKey = `login-fail:${email}`;
    this.limiter.assertOpen(failuresKey, LOGIN_FAILURES.limit);
    const rows = await this.prisma.$queryRaw<LoginRow[]>`
      SELECT id, "tenantId", email, name, "passwordHash", role
      FROM auth_find_user_by_email(${email})
    `;
    const row = rows[0];
    const ok = await verifyPassword(password, row?.passwordHash ?? "scrypt$invalid$invalid");
    if (!row || !ok) {
      this.limiter.hit(failuresKey, LOGIN_FAILURES.limit + 1, LOGIN_FAILURES.windowMs);
      throw new UnauthorizedException("invalid_credentials");
    }
    this.limiter.clear(failuresKey);
    const token = await this.prisma.withTenant(row.tenantId, (tx) =>
      this.openSession(tx, row.id, row.tenantId, meta),
    );
    return { user: toAuthUser(row), token };
  }

  private async openSession(
    tx: Prisma.TransactionClient,
    userId: string,
    tenantId: string,
    meta: SessionMeta,
  ): Promise<string> {
    const expiresAt = new Date(Date.now() + SESSION_TTL_SECONDS * 1000);
    const session = await tx.session.create({
      data: {
        tenantId,
        userId,
        expiresAt,
        ip: meta.ip.slice(0, 64),
        userAgent: meta.userAgent.slice(0, 300),
      },
    });
    return issueSession(session.id, userId, tenantId, expiresAt);
  }

  /** Loads the signed-in user when the session row is live. */
  async resolve(claims: SessionClaims): Promise<AuthUser> {
    const session = await this.prisma.withTenant(claims.tenantId, (tx) =>
      tx.session.findUnique({ where: { id: claims.sid }, include: { user: true } }),
    );
    if (
      !session ||
      session.revokedAt ||
      session.expiresAt.getTime() < Date.now() ||
      session.userId !== claims.sub
    ) {
      throw new UnauthorizedException("invalid_credentials");
    }
    return toAuthUser(session.user);
  }

  async logout(claims: SessionClaims | undefined): Promise<void> {
    if (!claims) {
      return;
    }
    await this.prisma.withTenant(claims.tenantId, (tx) =>
      tx.session.updateMany({ where: { id: claims.sid, revokedAt: null }, data: { revokedAt: new Date() } }),
    );
  }

  /** Signs the user out on every device. */
  async logoutAll(actor: AuthUser): Promise<void> {
    await this.prisma.withTenant(actor.tenantId, (tx) =>
      tx.session.updateMany({ where: { userId: actor.id, revokedAt: null }, data: { revokedAt: new Date() } }),
    );
  }
}

export function rethrowPrisma(error: unknown): never {
  if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
    throw new ConflictException("email_taken");
  }
  throw error;
}

export function toAuthUser(user: {
  id: string;
  tenantId: string;
  email: string;
  name: string;
  role: string;
}): AuthUser {
  if (!isStaffRole(user.role)) {
    throw new UnauthorizedException("invalid_credentials");
  }
  return {
    id: user.id,
    tenantId: user.tenantId,
    email: user.email,
    name: user.name,
    role: user.role,
  };
}

export function parseStaffBody(body: unknown): {
  email: string;
  password: string;
  name: string;
  role: StaffRole;
} {
  const record = recordOf(body);
  const name = clean(record.name, 120);
  const role = clean(record.role, 40);
  const { email, password } = parseCredentials(body);
  if (!name || !isStaffRole(role)) {
    throw new BadRequestException("invalid_input");
  }
  return { email, password, name, role };
}
