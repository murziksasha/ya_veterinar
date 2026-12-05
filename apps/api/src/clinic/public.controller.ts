import { Body, Controller, Get, Param, Post } from "@nestjs/common";
import { RULES, RateLimit } from "../common/rate-limit";
import { PublicService } from "./public.service";

@Controller("public/clinics")
export class PublicClinicController {
  constructor(private readonly publicService: PublicService) {}

  @Get(":slug")
  @RateLimit(RULES.publicRead)
  clinicBySlug(@Param("slug") slug: string) {
    return this.publicService.publicClinic(slug);
  }

  @Post(":slug/appointments")
  @RateLimit(RULES.publicBook)
  book(@Param("slug") slug: string, @Body() body: unknown) {
    return this.publicService.book(slug, body);
  }
}
