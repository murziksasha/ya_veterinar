import { Injectable } from "@nestjs/common";
import type { AuthUser, OverviewDto } from "@vetsync/shared";
import { PrismaService } from "../prisma/prisma.service";
import { listAdapters } from "./adapters";
import { parseDate } from "./text";

@Injectable()
export class ReportsService {
  constructor(private readonly prisma: PrismaService) {}

  plugins(): ReturnType<typeof listAdapters> {
    return listAdapters();
  }

  /** Clinic counters. `dayStart`/`dayEnd` let the browser define "today" in its own zone. */
  overview(actor: AuthUser, dayStartRaw: unknown, dayEndRaw: unknown): Promise<OverviewDto> {
    const now = new Date();
    const dayStart = parseDate(dayStartRaw, false) ?? new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
    const dayEnd = parseDate(dayEndRaw, false) ?? new Date(dayStart.getTime() + 24 * 60 * 60 * 1000);
    return this.prisma.withTenant(actor.tenantId, async (tx) => {
      const [clients, patients, due, paid, scheduled, today, unpaid, low] = await Promise.all([
        tx.client.count({ where: { archivedAt: null } }),
        tx.patient.count({ where: { archivedAt: null } }),
        tx.vaccination.count({ where: { nextDueAt: { lte: now }, patient: { archivedAt: null } } }),
        tx.invoice.aggregate({ where: { status: "paid" }, _sum: { totalKop: true } }),
        tx.appointment.count({ where: { status: "scheduled", start: { gte: now } } }),
        tx.appointment.count({ where: { status: { not: "cancelled" }, start: { gte: dayStart, lt: dayEnd } } }),
        tx.invoice.count({ where: { status: "draft" } }),
        tx.$queryRaw<Array<{ count: bigint }>>`
          SELECT count(*) AS count FROM "InventoryItem"
          WHERE "archivedAt" IS NULL AND quantity <= threshold AND threshold > 0
        `,
      ]);
      return {
        clients,
        patients,
        lowStock: Number(low[0].count),
        dueVaccinations: due,
        revenueKop: paid._sum.totalKop ?? 0,
        scheduled,
        todayVisits: today,
        unpaidInvoices: unpaid,
      };
    });
  }

  auditLog(actor: AuthUser) {
    return this.prisma.withTenant(actor.tenantId, (tx) =>
      tx.auditLog.findMany({
        orderBy: { at: "desc" },
        take: 200,
        select: { id: true, actorId: true, action: true, entity: true, entityId: true, at: true },
      }),
    );
  }
}
