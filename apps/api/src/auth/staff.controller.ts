import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  ForbiddenException,
  Get,
  NotFoundException,
  Param,
  Post,
  UseGuards,
} from "@nestjs/common";
import { manageableRoles, type AuthUser } from "@vetsync/shared";
import { AuditService } from "../clinic/audit.service";
import { Allow } from "../common/permissions";
import { PrismaService } from "../prisma/prisma.service";
import { AuthGuard } from "./auth.guard";
import { hashPassword } from "./password";
import { CurrentUser } from "./current-user";
import { parseStaffBody, rethrowPrisma, toAuthUser } from "./auth.service";

@Controller("staff")
@UseGuards(AuthGuard)
export class StaffController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  @Get()
  list(@CurrentUser() actor: AuthUser): Promise<AuthUser[]> {
    return this.prisma.withTenant(actor.tenantId, async (tx) => {
      const users = await tx.user.findMany({ orderBy: { createdAt: "asc" } });
      return users.map(toAuthUser);
    });
  }

  @Post()
  @Allow("manageStaff")
  async create(@CurrentUser() actor: AuthUser, @Body() body: unknown): Promise<AuthUser> {
    const input = parseStaffBody(body);
    if (!manageableRoles(actor.role).includes(input.role)) {
      throw new ForbiddenException("forbidden");
    }
    const passwordHash = await hashPassword(input.password);
    try {
      return await this.prisma.withTenant(actor.tenantId, async (tx) => {
        const user = await tx.user.create({
          data: {
            tenantId: actor.tenantId,
            email: input.email,
            name: input.name,
            role: input.role,
            passwordHash,
          },
        });
        await this.audit.log(tx, actor, "staff.create", "User", user.id);
        return toAuthUser(user);
      });
    } catch (error) {
      rethrowPrisma(error);
    }
  }

  @Delete(":id")
  @Allow("manageStaff")
  async remove(@CurrentUser() actor: AuthUser, @Param("id") id: string): Promise<{ ok: true }> {
    await this.prisma.withTenant(actor.tenantId, async (tx) => {
      const target = await tx.user.findUnique({ where: { id } });
      if (!target) {
        throw new NotFoundException("not_found");
      }
      if (actor.id === id) {
        throw new BadRequestException("cannot_remove_self");
      }
      if (!manageableRoles(actor.role).includes(toAuthUser(target).role)) {
        throw new ForbiddenException("forbidden");
      }
      /* istanbul ignore next -- the acting owner always remains; guards against concurrent removals */
      if (target.role === "owner") {
        const owners = await tx.user.count({ where: { role: "owner" } });
        if (owners <= 1) {
          throw new BadRequestException("last_owner");
        }
      }
      await tx.user.delete({ where: { id } });
      await this.audit.log(tx, actor, "staff.remove", "User", id);
    });
    return { ok: true };
  }
}
