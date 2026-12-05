import { BadRequestException, Injectable } from "@nestjs/common";
import { DIAGNOSTIC_SOURCES, isOneOf, type AuthUser } from "@vetsync/shared";
import { PrismaService } from "../prisma/prisma.service";
import { buildStudy } from "./adapters";
import { AuditService } from "./audit.service";
import { requireActivePatient } from "./crm.service";
import { parseDate, recordOf, requiredText, text } from "./text";

const DUE_WINDOW_DAYS = 14;

@Injectable()
export class MedicalService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  addRecord(actor: AuthUser, patientId: string, body: unknown) {
    const input = recordOf(body);
    const data = {
      complaint: requiredText(input.complaint, 500),
      findings: text(input.findings, 2000),
      diagnosis: text(input.diagnosis, 500),
      treatment: text(input.treatment, 2000),
    };
    return this.prisma.withTenant(actor.tenantId, async (tx) => {
      await requireActivePatient(tx, patientId);
      const record = await tx.medicalRecord.create({
        data: { tenantId: actor.tenantId, patientId, authorId: actor.id, ...data },
      });
      await this.audit.log(tx, actor, "record.create", "MedicalRecord", record.id);
      return record;
    });
  }

  addVaccination(actor: AuthUser, patientId: string, body: unknown) {
    const input = recordOf(body);
    const vaccine = requiredText(input.vaccine, 120);
    const givenAt = parseDate(input.givenAt, true) as Date;
    const nextDueAt = parseDate(input.nextDueAt, false);
    if (nextDueAt && nextDueAt.getTime() <= givenAt.getTime()) {
      throw new BadRequestException("invalid_input");
    }
    return this.prisma.withTenant(actor.tenantId, async (tx) => {
      await requireActivePatient(tx, patientId);
      const row = await tx.vaccination.create({
        data: { tenantId: actor.tenantId, patientId, authorId: actor.id, vaccine, givenAt, nextDueAt, batch: text(input.batch, 80) },
      });
      await this.audit.log(tx, actor, "vaccination.create", "Vaccination", row.id);
      return row;
    });
  }

  /** Overdue vaccinations and those due within the next two weeks. */
  dueVaccinations(actor: AuthUser) {
    const until = new Date(Date.now() + DUE_WINDOW_DAYS * 24 * 60 * 60 * 1000);
    return this.prisma.withTenant(actor.tenantId, (tx) =>
      tx.vaccination.findMany({
        where: { nextDueAt: { lte: until }, patient: { archivedAt: null } },
        orderBy: { nextDueAt: "asc" },
        take: 200,
        include: {
          patient: { select: { id: true, name: true, client: { select: { id: true, name: true, phone: true } } } },
        },
      }),
    );
  }

  addStudy(actor: AuthUser, patientId: string, body: unknown) {
    const input = recordOf(body);
    const source = requiredText(input.source, 40);
    if (!isOneOf(DIAGNOSTIC_SOURCES, source)) {
      throw new BadRequestException("unknown_adapter");
    }
    const title = requiredText(input.title, 160);
    const fileName = text(input.fileName, 200);
    return this.prisma.withTenant(actor.tenantId, async (tx) => {
      await requireActivePatient(tx, patientId);
      const built = buildStudy(source, { title, fileName });
      const row = await tx.diagnosticStudy.create({
        data: {
          tenantId: actor.tenantId,
          patientId,
          source,
          title,
          modality: text(input.modality, 80),
          fileName,
          storageKey: built.externalId,
          payload: built.payload,
          status: built.status,
        },
      });
      await this.audit.log(tx, actor, "study.create", "DiagnosticStudy", row.id);
      return row;
    });
  }
}
