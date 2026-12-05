import { BadRequestException, ConflictException, Injectable, NotFoundException } from "@nestjs/common";
import type { Prisma } from "@prisma/client";
import { APPOINTMENT_STATUSES, isOneOf, type AuthUser } from "@vetsync/shared";
import { PrismaService } from "../prisma/prisma.service";
import { AuditService } from "./audit.service";
import { requireActivePatient } from "./crm.service";
import { parseDate, parseInstant, recordOf, text } from "./text";

type Tx = Prisma.TransactionClient;

const MAX_DURATION_MS = 12 * 60 * 60 * 1000;

export const APPOINTMENT_INCLUDE = {
  patient: {
    select: { id: true, name: true, species: true, client: { select: { id: true, name: true, phone: true } } },
  },
  staff: { select: { id: true, name: true } },
} as const;

export function checkRange(start: Date, end: Date): void {
  if (end.getTime() <= start.getTime() || end.getTime() - start.getTime() > MAX_DURATION_MS) {
    throw new BadRequestException("invalid_input");
  }
}

/**
 * Serialises scheduling per clinic and rejects overlaps for the same patient or the same doctor.
 * Must run inside the tenant transaction.
 */
export async function assertSlotFree(
  tx: Tx,
  tenantId: string,
  slot: { patientId: string; staffId: string | null; start: Date; end: Date; ignoreId?: string },
): Promise<void> {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`schedule:${tenantId}`}))`;
  const owners: Prisma.AppointmentWhereInput[] = [{ patientId: slot.patientId }];
  if (slot.staffId) {
    owners.push({ staffId: slot.staffId });
  }
  const clash = await tx.appointment.findFirst({
    where: {
      status: "scheduled",
      start: { lt: slot.end },
      end: { gt: slot.start },
      OR: owners,
      ...(slot.ignoreId ? { id: { not: slot.ignoreId } } : {}),
    },
    select: { id: true },
  });
  if (clash) {
    throw new ConflictException("slot_taken");
  }
}

@Injectable()
export class ScheduleService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  listAppointments(actor: AuthUser, fromRaw: unknown, toRaw: unknown, staffRaw: unknown) {
    const from = parseDate(fromRaw, false);
    const to = parseDate(toRaw, false);
    const staffId = text(staffRaw, 40);
    return this.prisma.withTenant(actor.tenantId, (tx) =>
      tx.appointment.findMany({
        where: {
          start: { gte: from ?? undefined, lte: to ?? undefined },
          ...(staffId ? { staffId } : {}),
        },
        orderBy: { start: "asc" },
        take: 500,
        include: APPOINTMENT_INCLUDE,
      }),
    );
  }

  createAppointment(actor: AuthUser, body: unknown) {
    const input = recordOf(body);
    const patientId = text(input.patientId, 40);
    const start = parseInstant(input.start);
    const end = parseInstant(input.end);
    checkRange(start, end);
    const staffId = text(input.staffId, 40) || null;
    const note = text(input.note, 300);
    return this.prisma.withTenant(actor.tenantId, async (tx) => {
      await requireActivePatient(tx, patientId);
      await this.requireStaff(tx, staffId);
      await assertSlotFree(tx, actor.tenantId, { patientId, staffId, start, end });
      const appointment = await tx.appointment.create({
        data: { tenantId: actor.tenantId, patientId, staffId, start, end, note, source: "clinic" },
        include: APPOINTMENT_INCLUDE,
      });
      await this.audit.log(tx, actor, "appointment.create", "Appointment", appointment.id);
      return appointment;
    });
  }

  /** Changes status, or reschedules (start, end, doctor) with the same overlap rules. */
  updateAppointment(actor: AuthUser, id: string, body: unknown) {
    const input = recordOf(body);
    const status = text(input.status, 20);
    if (status && !isOneOf(APPOINTMENT_STATUSES, status)) {
      throw new BadRequestException("invalid_input");
    }
    return this.prisma.withTenant(actor.tenantId, async (tx) => {
      const row = await tx.appointment.findUnique({ where: { id } });
      if (!row) {
        throw new NotFoundException("not_found");
      }
      const start = "start" in input ? parseInstant(input.start) : row.start;
      const end = "end" in input ? parseInstant(input.end) : row.end;
      const staffId = "staffId" in input ? text(input.staffId, 40) || null : row.staffId;
      const nextStatus = status ? (status as (typeof APPOINTMENT_STATUSES)[number]) : row.status;
      checkRange(start, end);
      await this.requireStaff(tx, staffId);
      if (nextStatus === "scheduled") {
        await assertSlotFree(tx, actor.tenantId, { patientId: row.patientId, staffId, start, end, ignoreId: id });
      }
      const appointment = await tx.appointment.update({
        where: { id },
        data: { status: nextStatus, start, end, staffId, ...("note" in input ? { note: text(input.note, 300) } : {}) },
        include: APPOINTMENT_INCLUDE,
      });
      await this.audit.log(tx, actor, "appointment.update", "Appointment", id);
      return appointment;
    });
  }

  private async requireStaff(tx: Tx, staffId: string | null): Promise<void> {
    if (!staffId) {
      return;
    }
    const staff = await tx.user.findUnique({ where: { id: staffId }, select: { id: true } });
    if (!staff) {
      throw new NotFoundException("not_found");
    }
  }
}
