import { Injectable } from "@nestjs/common";
import type { Prisma } from "@prisma/client";
import type { AuthUser } from "@vetsync/shared";

/** Writes append-only audit entries inside the caller's tenant transaction. */
@Injectable()
export class AuditService {
  async log(tx: Prisma.TransactionClient, actor: AuthUser, action: string, entity: string, entityId: string): Promise<void> {
    await tx.auditLog.create({
      data: { tenantId: actor.tenantId, actorId: actor.id, action, entity, entityId },
    });
  }
}
