import { BadRequestException, Injectable, NotFoundException } from "@nestjs/common";
import type { Prisma } from "@prisma/client";
import type { AuthUser } from "@vetsync/shared";
import { PrismaService } from "../prisma/prisma.service";
import { AuditService } from "./audit.service";
import {
  normalizePhone,
  optionalBool,
  optionalEmail,
  optionalNumber,
  parseDate,
  recordOf,
  requiredText,
  take,
  text,
} from "./text";

const CLIENT_BRIEF = { select: { id: true, name: true, phone: true } } as const;

type PatientFields = {
  name: string;
  species: string;
  breed: string;
  sex: string;
  color: string;
  microchip: string;
  allergies: string;
  neutered: boolean;
  weightKg: number | null;
  birthDate: Date | null;
};

function patientFields(input: Record<string, unknown>): PatientFields {
  return {
    name: requiredText(input.name, 120),
    species: requiredText(input.species, 80),
    breed: text(input.breed, 80),
    sex: text(input.sex, 20),
    color: text(input.color, 80),
    microchip: text(input.microchip, 40),
    allergies: text(input.allergies, 500),
    neutered: optionalBool(input.neutered),
    weightKg: optionalNumber(input.weightKg, 0, 2000),
    birthDate: parseDate(input.birthDate, false),
  };
}

@Injectable()
export class CrmService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  listClients(actor: AuthUser, q: unknown, limit: unknown) {
    const query = text(q, 100);
    const where: Prisma.ClientWhereInput = { archivedAt: null };
    if (query) {
      where.OR = [
        { name: { contains: query, mode: "insensitive" } },
        { phone: { contains: query.replace(/[^\d+]/g, "") || query } },
        { email: { contains: query, mode: "insensitive" } },
        { patients: { some: { name: { contains: query, mode: "insensitive" }, archivedAt: null } } },
      ];
    }
    return this.prisma.withTenant(actor.tenantId, (tx) =>
      tx.client.findMany({
        where,
        orderBy: { name: "asc" },
        take: take(limit),
        include: { patients: { where: { archivedAt: null }, orderBy: { name: "asc" } } },
      }),
    );
  }

  createClient(actor: AuthUser, body: unknown) {
    const input = recordOf(body);
    const data = {
      name: requiredText(input.name, 120),
      phone: normalizePhone(input.phone),
      email: optionalEmail(input.email),
      note: text(input.note, 500),
    };
    return this.prisma.withTenant(actor.tenantId, async (tx) => {
      const client = await tx.client.create({ data: { tenantId: actor.tenantId, ...data } });
      await this.audit.log(tx, actor, "client.create", "Client", client.id);
      return client;
    });
  }

  async getClient(actor: AuthUser, id: string) {
    const row = await this.prisma.withTenant(actor.tenantId, (tx) =>
      tx.client.findFirst({
        where: { id, archivedAt: null },
        include: { patients: { where: { archivedAt: null }, orderBy: { name: "asc" } } },
      }),
    );
    if (!row) {
      throw new NotFoundException("not_found");
    }
    return row;
  }

  updateClient(actor: AuthUser, id: string, body: unknown) {
    const input = recordOf(body);
    const data: Prisma.ClientUpdateInput = {};
    if ("name" in input) data.name = requiredText(input.name, 120);
    if ("phone" in input) data.phone = normalizePhone(input.phone);
    if ("email" in input) data.email = optionalEmail(input.email);
    if ("note" in input) data.note = text(input.note, 500);
    return this.prisma.withTenant(actor.tenantId, async (tx) => {
      await this.requireClient(tx, id);
      const client = await tx.client.update({ where: { id }, data });
      await this.audit.log(tx, actor, "client.update", "Client", id);
      return client;
    });
  }

  archiveClient(actor: AuthUser, id: string) {
    return this.prisma.withTenant(actor.tenantId, async (tx) => {
      await this.requireClient(tx, id);
      const now = new Date();
      await tx.patient.updateMany({ where: { clientId: id, archivedAt: null }, data: { archivedAt: now } });
      await tx.client.update({ where: { id }, data: { archivedAt: now } });
      await this.audit.log(tx, actor, "client.archive", "Client", id);
      return { ok: true as const };
    });
  }

  listPatients(actor: AuthUser, q: unknown, clientId: unknown, limit: unknown) {
    const query = text(q, 100);
    const where: Prisma.PatientWhereInput = { archivedAt: null };
    const owner = text(clientId, 40);
    if (owner) {
      where.clientId = owner;
    }
    if (query) {
      where.OR = [
        { name: { contains: query, mode: "insensitive" } },
        { microchip: { contains: query } },
        { client: { name: { contains: query, mode: "insensitive" } } },
        { client: { phone: { contains: query.replace(/[^\d+]/g, "") || query } } },
      ];
    }
    return this.prisma.withTenant(actor.tenantId, (tx) =>
      tx.patient.findMany({ where, orderBy: { name: "asc" }, take: take(limit), include: { client: CLIENT_BRIEF } }),
    );
  }

  createPatient(actor: AuthUser, body: unknown) {
    const input = recordOf(body);
    const clientId = requiredText(input.clientId, 40);
    const fields = patientFields(input);
    return this.prisma.withTenant(actor.tenantId, async (tx) => {
      await this.requireClient(tx, clientId);
      const patient = await tx.patient.create({
        data: { tenantId: actor.tenantId, clientId, ...fields },
        include: { client: CLIENT_BRIEF },
      });
      await this.audit.log(tx, actor, "patient.create", "Patient", patient.id);
      return patient;
    });
  }

  updatePatient(actor: AuthUser, id: string, body: unknown) {
    const input = recordOf(body);
    const current = patientFields({ name: "x", species: "x", ...input });
    const data: Prisma.PatientUpdateInput = {};
    for (const key of Object.keys(current) as Array<keyof PatientFields>) {
      if (key in input) {
        (data as Record<string, unknown>)[key] = current[key];
      }
    }
    return this.prisma.withTenant(actor.tenantId, async (tx) => {
      await this.requirePatient(tx, id);
      const patient = await tx.patient.update({ where: { id }, data, include: { client: CLIENT_BRIEF } });
      await this.audit.log(tx, actor, "patient.update", "Patient", id);
      return patient;
    });
  }

  archivePatient(actor: AuthUser, id: string) {
    return this.prisma.withTenant(actor.tenantId, async (tx) => {
      await this.requirePatient(tx, id);
      await tx.patient.update({ where: { id }, data: { archivedAt: new Date() } });
      await this.audit.log(tx, actor, "patient.archive", "Patient", id);
      return { ok: true as const };
    });
  }

  async getPatient(actor: AuthUser, id: string) {
    const row = await this.prisma.withTenant(actor.tenantId, (tx) =>
      tx.patient.findFirst({
        where: { id, archivedAt: null },
        include: {
          client: { select: { id: true, name: true, phone: true, email: true } },
          records: { orderBy: { at: "desc" } },
          vaccines: { orderBy: { givenAt: "desc" } },
          studies: { orderBy: { createdAt: "desc" } },
          visits: { orderBy: { start: "desc" }, include: { staff: { select: { id: true, name: true } } } },
        },
      }),
    );
    if (!row) {
      throw new NotFoundException("not_found");
    }
    return row;
  }

  private async requireClient(tx: Prisma.TransactionClient, id: string): Promise<void> {
    const client = await tx.client.findFirst({ where: { id, archivedAt: null }, select: { id: true } });
    if (!client) {
      throw new NotFoundException("not_found");
    }
  }

  private async requirePatient(tx: Prisma.TransactionClient, id: string): Promise<void> {
    const patient = await tx.patient.findFirst({ where: { id, archivedAt: null }, select: { id: true } });
    if (!patient) {
      throw new NotFoundException("not_found");
    }
  }
}

/** Shared guard for services that attach rows to a patient. */
export async function requireActivePatient(tx: Prisma.TransactionClient, id: string): Promise<void> {
  if (!id) {
    throw new BadRequestException("invalid_input");
  }
  const patient = await tx.patient.findFirst({ where: { id, archivedAt: null }, select: { id: true } });
  if (!patient) {
    throw new NotFoundException("not_found");
  }
}
