import { Module } from "@nestjs/common";
import { AuthModule } from "./auth/auth.module";
import { ClinicModule } from "./clinic/clinic.module";
import { CommonModule } from "./common/common.module";
import { HealthController } from "./health/health.controller";
import { PrismaModule } from "./prisma/prisma.module";

@Module({
  imports: [PrismaModule, CommonModule, AuthModule, ClinicModule],
  controllers: [HealthController],
})
export class AppModule {}
