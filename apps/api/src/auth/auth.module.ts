import { Module } from "@nestjs/common";
import { AuditService } from "../clinic/audit.service";
import { AuthController } from "./auth.controller";
import { AuthGuard } from "./auth.guard";
import { AuthService } from "./auth.service";
import { StaffController } from "./staff.controller";

@Module({
  controllers: [AuthController, StaffController],
  providers: [AuthService, AuthGuard, AuditService],
  exports: [AuthService, AuthGuard],
})
export class AuthModule {}
