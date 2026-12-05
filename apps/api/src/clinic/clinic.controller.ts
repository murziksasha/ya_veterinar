import { Body, Controller, Delete, Get, Param, Patch, Post, Query, UseGuards } from "@nestjs/common";
import type { AuthUser } from "@vetsync/shared";
import { AuthGuard } from "../auth/auth.guard";
import { CurrentUser } from "../auth/current-user";
import { Allow } from "../common/permissions";
import { BillingService } from "./billing.service";
import { InventoryService } from "./inventory.service";
import { MedicalService } from "./medical.service";
import { NotifyService } from "./notify.service";
import { ReportsService } from "./reports.service";
import { ScheduleService } from "./schedule.service";

/** Medical history. Writes are limited to doctors and owners. */
@Controller()
@UseGuards(AuthGuard)
@Allow("read")
export class MedicalController {
  constructor(private readonly medical: MedicalService) {}

  @Post("patients/:id/records")
  @Allow("medicalWrite")
  addRecord(@CurrentUser() actor: AuthUser, @Param("id") id: string, @Body() body: unknown) {
    return this.medical.addRecord(actor, id, body);
  }

  @Post("patients/:id/vaccinations")
  @Allow("medicalWrite")
  addVaccination(@CurrentUser() actor: AuthUser, @Param("id") id: string, @Body() body: unknown) {
    return this.medical.addVaccination(actor, id, body);
  }

  @Post("patients/:id/studies")
  @Allow("medicalWrite")
  addStudy(@CurrentUser() actor: AuthUser, @Param("id") id: string, @Body() body: unknown) {
    return this.medical.addStudy(actor, id, body);
  }

  @Get("vaccinations/due")
  due(@CurrentUser() actor: AuthUser) {
    return this.medical.dueVaccinations(actor);
  }
}

@Controller("appointments")
@UseGuards(AuthGuard)
@Allow("read")
export class ScheduleController {
  constructor(private readonly schedule: ScheduleService) {}

  @Get()
  list(
    @CurrentUser() actor: AuthUser,
    @Query("from") from?: string,
    @Query("to") to?: string,
    @Query("staffId") staffId?: string,
  ) {
    return this.schedule.listAppointments(actor, from, to, staffId);
  }

  @Post()
  @Allow("schedule")
  create(@CurrentUser() actor: AuthUser, @Body() body: unknown) {
    return this.schedule.createAppointment(actor, body);
  }

  @Patch(":id")
  @Allow("schedule")
  update(@CurrentUser() actor: AuthUser, @Param("id") id: string, @Body() body: unknown) {
    return this.schedule.updateAppointment(actor, id, body);
  }
}

@Controller("inventory")
@UseGuards(AuthGuard)
@Allow("read")
export class InventoryController {
  constructor(private readonly inventory: InventoryService) {}

  @Get()
  list(@CurrentUser() actor: AuthUser, @Query("q") q?: string, @Query("take") limit?: string) {
    return this.inventory.listItems(actor, q, limit);
  }

  @Post()
  @Allow("inventoryManage")
  create(@CurrentUser() actor: AuthUser, @Body() body: unknown) {
    return this.inventory.createItem(actor, body);
  }

  @Post(":id/movements")
  @Allow("inventoryMove")
  move(@CurrentUser() actor: AuthUser, @Param("id") id: string, @Body() body: unknown) {
    return this.inventory.moveStock(actor, id, body);
  }

  @Delete(":id")
  @Allow("archive")
  archive(@CurrentUser() actor: AuthUser, @Param("id") id: string) {
    return this.inventory.archiveItem(actor, id);
  }
}

/** Clinic invoices to pet owners. */
@Controller("invoices")
@UseGuards(AuthGuard)
@Allow("read")
export class BillingController {
  constructor(private readonly billing: BillingService) {}

  @Get()
  list(@CurrentUser() actor: AuthUser, @Query("status") status?: string, @Query("clientId") clientId?: string) {
    return this.billing.listInvoices(actor, status, clientId);
  }

  @Post()
  @Allow("invoiceCreate")
  create(@CurrentUser() actor: AuthUser, @Body() body: unknown) {
    return this.billing.createInvoice(actor, body);
  }

  @Post(":id/pay")
  @Allow("invoicePay")
  pay(@CurrentUser() actor: AuthUser, @Param("id") id: string, @Body() body: unknown) {
    return this.billing.pay(actor, id, body);
  }

  @Post(":id/void")
  @Allow("invoiceVoid")
  void(@CurrentUser() actor: AuthUser, @Param("id") id: string) {
    return this.billing.voidInvoice(actor, id);
  }

  @Post(":id/fiscal")
  @Allow("fiscal")
  fiscal(@CurrentUser() actor: AuthUser, @Param("id") id: string, @Body() body: unknown) {
    return this.billing.fiscalize(actor, id, body);
  }
}

@Controller("notifications")
@UseGuards(AuthGuard)
@Allow("notify")
export class NotifyController {
  constructor(private readonly notify: NotifyService) {}

  @Get()
  list(@CurrentUser() actor: AuthUser) {
    return this.notify.list(actor);
  }

  @Post()
  create(@CurrentUser() actor: AuthUser, @Body() body: unknown) {
    return this.notify.create(actor, body);
  }

  @Post(":id/dispatch")
  dispatch(@CurrentUser() actor: AuthUser, @Param("id") id: string) {
    return this.notify.dispatch(actor, id);
  }
}

@Controller()
@UseGuards(AuthGuard)
export class ReportsController {
  constructor(private readonly reports: ReportsService) {}

  @Get("plugins")
  @Allow("read")
  plugins() {
    return this.reports.plugins();
  }

  @Get("bi/overview")
  @Allow("reports")
  overview(@CurrentUser() actor: AuthUser, @Query("dayStart") dayStart?: string, @Query("dayEnd") dayEnd?: string) {
    return this.reports.overview(actor, dayStart, dayEnd);
  }

  @Get("audit")
  @Allow("auditRead")
  audit(@CurrentUser() actor: AuthUser) {
    return this.reports.auditLog(actor);
  }
}
