import { BadRequestException, Injectable, NotFoundException } from "@nestjs/common";
import { NOTIFY_CHANNELS, isOneOf, type AuthUser } from "@vetsync/shared";
import { PrismaService } from "../prisma/prisma.service";
import { buildNotification } from "./adapters";
import { AuditService } from "./audit.service";
import { recordOf, requiredText } from "./text";

const PUBLIC_FIELDS = { id: true, channel: true, destination: true, body: true, status: true, createdAt: true } as const;

@Injectable()
export class NotifyService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  list(actor: AuthUser) {
    return this.prisma.withTenant(actor.tenantId, (tx) =>
      tx.notificationMessage.findMany({ orderBy: { createdAt: "desc" }, take: 200, select: PUBLIC_FIELDS }),
    );
  }

  create(actor: AuthUser, body: unknown) {
    const input = recordOf(body);
    const channel = requiredText(input.channel, 20);
    if (!isOneOf(NOTIFY_CHANNELS, channel)) {
      throw new BadRequestException("unknown_adapter");
    }
    const destination = requiredText(input.destination, 200);
    const text = requiredText(input.body, 1000);
    return this.prisma.withTenant(actor.tenantId, (tx) =>
      tx.notificationMessage.create({
        data: { tenantId: actor.tenantId, channel, destination, body: text },
        select: PUBLIC_FIELDS,
      }),
    );
  }

  /** Builds the provider payload. Delivery is not connected yet, so the status is "prepared". */
  dispatch(actor: AuthUser, id: string) {
    return this.prisma.withTenant(actor.tenantId, async (tx) => {
      const row = await tx.notificationMessage.findUnique({ where: { id } });
      if (!row) {
        throw new NotFoundException("not_found");
      }
      if (row.status !== "queued") {
        throw new BadRequestException("already_sent");
      }
      const built = buildNotification(row.channel, { destination: row.destination, body: row.body });
      const saved = await tx.notificationMessage.update({
        where: { id },
        data: { status: built.status, payload: built.payload },
        select: PUBLIC_FIELDS,
      });
      await this.audit.log(tx, actor, "notification.dispatch", "NotificationMessage", id);
      return saved;
    });
  }
}
