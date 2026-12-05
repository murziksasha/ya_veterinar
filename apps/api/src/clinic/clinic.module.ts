import { Module } from "@nestjs/common";
import { AuthModule } from "../auth/auth.module";
import { AuditService } from "./audit.service";
import { BillingService } from "./billing.service";
import {
  BillingController,
  InventoryController,
  MedicalController,
  NotifyController,
  ReportsController,
  ScheduleController,
} from "./clinic.controller";
import { CrmController } from "./crm.controller";
import { CrmService } from "./crm.service";
import { InventoryService } from "./inventory.service";
import { MedicalService } from "./medical.service";
import { NotifyService } from "./notify.service";
import { PublicClinicController } from "./public.controller";
import { PublicService } from "./public.service";
import { ReportsService } from "./reports.service";
import { ScheduleService } from "./schedule.service";

@Module({
  imports: [AuthModule],
  controllers: [
    CrmController,
    MedicalController,
    ScheduleController,
    InventoryController,
    BillingController,
    NotifyController,
    ReportsController,
    PublicClinicController,
  ],
  providers: [
    AuditService,
    CrmService,
    MedicalService,
    ScheduleService,
    InventoryService,
    BillingService,
    NotifyService,
    ReportsService,
    PublicService,
  ],
})
export class ClinicModule {}
