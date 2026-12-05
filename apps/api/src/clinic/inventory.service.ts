import { BadRequestException, Injectable, NotFoundException } from "@nestjs/common";
import type { Prisma } from "@prisma/client";
import type { AuthUser } from "@vetsync/shared";
import { PrismaService } from "../prisma/prisma.service";
import { AuditService } from "./audit.service";
import { optionalInt, recordOf, requiredText, take, text } from "./text";

@Injectable()
export class InventoryService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  listItems(actor: AuthUser, q: unknown, limit: unknown) {
    const query = text(q, 100);
    const where: Prisma.InventoryItemWhereInput = { archivedAt: null };
    if (query) {
      where.name = { contains: query, mode: "insensitive" };
    }
    return this.prisma.withTenant(actor.tenantId, (tx) =>
      tx.inventoryItem.findMany({ where, orderBy: { name: "asc" }, take: take(limit) }),
    );
  }

  createItem(actor: AuthUser, body: unknown) {
    const input = recordOf(body);
    const data = {
      name: requiredText(input.name, 120),
      unit: requiredText(input.unit, 20),
      threshold: optionalInt(input.threshold ?? 0, 0, 1_000_000),
    };
    return this.prisma.withTenant(actor.tenantId, async (tx) => {
      const item = await tx.inventoryItem.create({ data: { tenantId: actor.tenantId, ...data } });
      await this.audit.log(tx, actor, "inventory.create", "InventoryItem", item.id);
      return item;
    });
  }

  moveStock(actor: AuthUser, itemId: string, body: unknown) {
    const input = recordOf(body);
    const delta = optionalInt(input.delta, -1_000_000, 1_000_000);
    if (delta === 0) {
      throw new BadRequestException("invalid_input");
    }
    const note = text(input.note, 300);
    return this.prisma.withTenant(actor.tenantId, async (tx) => {
      const item = await tx.inventoryItem.findFirst({ where: { id: itemId, archivedAt: null } });
      if (!item) {
        throw new NotFoundException("not_found");
      }
      const quantity = item.quantity + delta;
      if (quantity < 0) {
        throw new BadRequestException("insufficient_stock");
      }
      const saved = await tx.inventoryItem.update({ where: { id: itemId }, data: { quantity } });
      const movement = await tx.stockMovement.create({
        data: { tenantId: actor.tenantId, itemId, delta, note, authorId: actor.id },
      });
      await this.audit.log(tx, actor, "inventory.move", "StockMovement", movement.id);
      return saved;
    });
  }

  archiveItem(actor: AuthUser, itemId: string) {
    return this.prisma.withTenant(actor.tenantId, async (tx) => {
      const item = await tx.inventoryItem.findFirst({ where: { id: itemId, archivedAt: null } });
      if (!item) {
        throw new NotFoundException("not_found");
      }
      await tx.inventoryItem.update({ where: { id: itemId }, data: { archivedAt: new Date() } });
      await this.audit.log(tx, actor, "inventory.archive", "InventoryItem", itemId);
      return { ok: true as const };
    });
  }
}
