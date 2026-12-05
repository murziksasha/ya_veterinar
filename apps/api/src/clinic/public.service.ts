import { Injectable, NotFoundException } from "@nestjs/common";
import { BadRequestException } from "@nestjs/common";
import type { PublicBookingResult, PublicClinicDto } from "@vetsync/shared";
import { CLINIC_BOOKINGS, RateLimiter } from "../common/rate-limit";
import { PrismaService } from "../prisma/prisma.service";
import { assertSlotFree } from "./schedule.service";
import { normalizePhone, parseInstant, recordOf, requiredText, text } from "./text";

const VISIT_MINUTES = 30;
const BOOKING_HORIZON_DAYS = 180;

@Injectable()
export class PublicService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly limiter: RateLimiter,
  ) {}

  private async clinic(slug: string): Promise<{ id: string; name: string; slug: string }> {
    const rows = await this.prisma.$queryRaw<Array<{ id: string; name: string; slug: string }>>`
      SELECT id, name, slug FROM public_clinic_by_slug(${text(slug, 80)})
    `;
    const row = rows[0];
    if (!row) {
      throw new NotFoundException("not_found");
    }
    return row;
  }

  /** Only what the booking page shows. No internal ids. */
  async publicClinic(slug: string): Promise<PublicClinicDto> {
    const row = await this.clinic(slug);
    return { name: row.name, slug: row.slug };
  }

  /**
   * Anonymous booking. Reuses the client by phone and the patient by name, rejects overlaps,
   * and caps bookings per clinic in addition to the per-IP route limit.
   */
  async book(slug: string, body: unknown): Promise<PublicBookingResult> {
    const input = recordOf(body);
    const ownerName = requiredText(input.ownerName, 120);
    const phone = normalizePhone(input.phone);
    if (!phone) {
      throw new BadRequestException("invalid_input");
    }
    const petName = requiredText(input.petName, 120);
    const species = requiredText(input.species, 80);
    const start = parseInstant(input.start);
    const now = Date.now();
    if (start.getTime() < now + 60_000 || start.getTime() > now + BOOKING_HORIZON_DAYS * 24 * 60 * 60 * 1000) {
      throw new BadRequestException("invalid_input");
    }
    const end = new Date(start.getTime() + VISIT_MINUTES * 60 * 1000);
    const clinic = await this.clinic(slug);
    this.limiter.hit(`clinic-bookings:${clinic.id}`, CLINIC_BOOKINGS.limit, CLINIC_BOOKINGS.windowMs);

    return this.prisma.withTenant(clinic.id, async (tx) => {
      const client =
        (await tx.client.findFirst({ where: { phone, archivedAt: null }, orderBy: { createdAt: "asc" } })) ??
        (await tx.client.create({ data: { tenantId: clinic.id, name: ownerName, phone } }));
      const patient =
        (await tx.patient.findFirst({
          where: { clientId: client.id, archivedAt: null, name: { equals: petName, mode: "insensitive" } },
        })) ??
        (await tx.patient.create({ data: { tenantId: clinic.id, clientId: client.id, name: petName, species } }));
      await assertSlotFree(tx, clinic.id, { patientId: patient.id, staffId: null, start, end });
      const appointment = await tx.appointment.create({
        data: {
          tenantId: clinic.id,
          patientId: patient.id,
          start,
          end,
          note: text(input.note, 300),
          source: "public",
        },
      });
      return { appointmentId: appointment.id, start: appointment.start.toISOString(), end: appointment.end.toISOString() };
    });
  }
}
