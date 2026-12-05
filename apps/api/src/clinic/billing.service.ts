import { BadRequestException, Injectable, NotFoundException } from "@nestjs/common";
import type { Prisma } from "@prisma/client";
import {
  FISCAL_PROVIDERS,
  INVOICE_STATUSES,
  PAYMENT_METHODS,
  isOneOf,
  type AuthUser,
} from "@vetsync/shared";
import { PrismaService } from "../prisma/prisma.service";
import { buildFiscal } from "./adapters";
import { AuditService } from "./audit.service";
import { optionalInt, recordOf, requiredText, text } from "./text";

const INVOICE_INCLUDE = {
  client: { select: { id: true, name: true } },
  lines: true,
  payments: { select: { id: true, method: true, amountKop: true, createdAt: true } },
  receipts: { select: { id: true, provider: true, status: true, createdAt: true } },
} as const;

/** Clinic invoices to pet owners (services and goods). VetSync itself is free. */
@Injectable()
export class BillingService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  listInvoices(actor: AuthUser, statusRaw: unknown, clientRaw: unknown) {
    const status = text(statusRaw, 10);
    const clientId = text(clientRaw, 40);
    const where: Prisma.InvoiceWhereInput = {};
    if (status && isOneOf(INVOICE_STATUSES, status)) {
      where.status = status;
    }
    if (clientId) {
      where.clientId = clientId;
    }
    return this.prisma.withTenant(actor.tenantId, (tx) =>
      tx.invoice.findMany({ where, orderBy: { createdAt: "desc" }, take: 200, include: INVOICE_INCLUDE }),
    );
  }

  createInvoice(actor: AuthUser, body: unknown) {
    const input = recordOf(body);
    const lines = Array.isArray(input.lines) ? input.lines : [];
    if (lines.length === 0 || lines.length > 100) {
      throw new BadRequestException("invalid_input");
    }
    const parsed = lines.map((line) => {
      const row = recordOf(line);
      return {
        description: requiredText(row.description, 200),
        qty: optionalInt(row.qty, 1, 10_000),
        unitKop: optionalInt(row.unitKop, 0, 100_000_000),
      };
    });
    const totalKop = parsed.reduce((sum, line) => sum + line.qty * line.unitKop, 0);
    if (totalKop > 2_000_000_000) {
      throw new BadRequestException("invalid_input");
    }
    const clientId = text(input.clientId, 40) || null;
    return this.prisma.withTenant(actor.tenantId, async (tx) => {
      if (clientId) {
        const client = await tx.client.findFirst({ where: { id: clientId, archivedAt: null }, select: { id: true } });
        if (!client) {
          throw new NotFoundException("not_found");
        }
      }
      const invoice = await tx.invoice.create({
        data: {
          tenantId: actor.tenantId,
          clientId,
          authorId: actor.id,
          totalKop,
          lines: { create: parsed.map((line) => ({ ...line, tenantId: actor.tenantId })) },
        },
        include: INVOICE_INCLUDE,
      });
      await this.audit.log(tx, actor, "invoice.create", "Invoice", invoice.id);
      return invoice;
    });
  }

  /** Records that the owner paid in full (cash, card terminal, or bank transfer). */
  pay(actor: AuthUser, invoiceId: string, body: unknown) {
    const method = requiredText(recordOf(body).method, 20);
    if (!isOneOf(PAYMENT_METHODS, method)) {
      throw new BadRequestException("invalid_input");
    }
    return this.prisma.withTenant(actor.tenantId, async (tx) => {
      const invoice = await this.draft(tx, invoiceId);
      await tx.payment.create({
        data: { tenantId: actor.tenantId, invoiceId, method, amountKop: invoice.totalKop, authorId: actor.id },
      });
      const saved = await tx.invoice.update({
        where: { id: invoiceId },
        data: { status: "paid", paidAt: new Date() },
        include: INVOICE_INCLUDE,
      });
      await this.audit.log(tx, actor, "invoice.pay", "Invoice", invoiceId);
      return saved;
    });
  }

  voidInvoice(actor: AuthUser, invoiceId: string) {
    return this.prisma.withTenant(actor.tenantId, async (tx) => {
      await this.draft(tx, invoiceId);
      const saved = await tx.invoice.update({ where: { id: invoiceId }, data: { status: "void" }, include: INVOICE_INCLUDE });
      await this.audit.log(tx, actor, "invoice.void", "Invoice", invoiceId);
      return saved;
    });
  }

  fiscalize(actor: AuthUser, invoiceId: string, body: unknown) {
    const provider = requiredText(recordOf(body).provider, 20);
    if (!isOneOf(FISCAL_PROVIDERS, provider)) {
      throw new BadRequestException("unknown_adapter");
    }
    return this.prisma.withTenant(actor.tenantId, async (tx) => {
      const invoice = await tx.invoice.findUnique({ where: { id: invoiceId }, include: { receipts: true } });
      if (!invoice) {
        throw new NotFoundException("not_found");
      }
      if (invoice.status !== "paid") {
        throw new BadRequestException("invoice_state");
      }
      if (invoice.receipts.length > 0) {
        throw new BadRequestException("already_fiscalized");
      }
      const built = buildFiscal(provider, { invoiceId, totalKop: invoice.totalKop });
      const receipt = await tx.fiscalReceipt.create({
        data: {
          tenantId: actor.tenantId,
          invoiceId,
          provider,
          externalId: built.externalId,
          payload: built.payload,
          status: built.status,
        },
      });
      await this.audit.log(tx, actor, "invoice.fiscal", "Invoice", invoiceId);
      return { id: receipt.id, provider: receipt.provider, status: receipt.status, createdAt: receipt.createdAt };
    });
  }

  private async draft(tx: Prisma.TransactionClient, invoiceId: string) {
    const invoice = await tx.invoice.findUnique({ where: { id: invoiceId } });
    if (!invoice) {
      throw new NotFoundException("not_found");
    }
    if (invoice.status !== "draft") {
      throw new BadRequestException("invoice_state");
    }
    return invoice;
  }
}
