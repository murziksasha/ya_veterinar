import { Body, Controller, Delete, Get, Param, Patch, Post, Query, UseGuards } from "@nestjs/common";
import type { AuthUser } from "@vetsync/shared";
import { AuthGuard } from "../auth/auth.guard";
import { CurrentUser } from "../auth/current-user";
import { Allow } from "../common/permissions";
import { CrmService } from "./crm.service";

@Controller()
@UseGuards(AuthGuard)
@Allow("read")
export class CrmController {
  constructor(private readonly crm: CrmService) {}

  @Get("clients")
  listClients(@CurrentUser() actor: AuthUser, @Query("q") q?: string, @Query("take") limit?: string) {
    return this.crm.listClients(actor, q, limit);
  }

  @Post("clients")
  @Allow("crmWrite")
  createClient(@CurrentUser() actor: AuthUser, @Body() body: unknown) {
    return this.crm.createClient(actor, body);
  }

  @Get("clients/:id")
  getClient(@CurrentUser() actor: AuthUser, @Param("id") id: string) {
    return this.crm.getClient(actor, id);
  }

  @Patch("clients/:id")
  @Allow("crmWrite")
  updateClient(@CurrentUser() actor: AuthUser, @Param("id") id: string, @Body() body: unknown) {
    return this.crm.updateClient(actor, id, body);
  }

  @Delete("clients/:id")
  @Allow("archive")
  archiveClient(@CurrentUser() actor: AuthUser, @Param("id") id: string) {
    return this.crm.archiveClient(actor, id);
  }

  @Get("patients")
  listPatients(
    @CurrentUser() actor: AuthUser,
    @Query("q") q?: string,
    @Query("clientId") clientId?: string,
    @Query("take") limit?: string,
  ) {
    return this.crm.listPatients(actor, q, clientId, limit);
  }

  @Post("patients")
  @Allow("crmWrite")
  createPatient(@CurrentUser() actor: AuthUser, @Body() body: unknown) {
    return this.crm.createPatient(actor, body);
  }

  @Get("patients/:id")
  getPatient(@CurrentUser() actor: AuthUser, @Param("id") id: string) {
    return this.crm.getPatient(actor, id);
  }

  @Patch("patients/:id")
  @Allow("crmWrite")
  updatePatient(@CurrentUser() actor: AuthUser, @Param("id") id: string, @Body() body: unknown) {
    return this.crm.updatePatient(actor, id, body);
  }

  @Delete("patients/:id")
  @Allow("archive")
  archivePatient(@CurrentUser() actor: AuthUser, @Param("id") id: string) {
    return this.crm.archivePatient(actor, id);
  }
}
