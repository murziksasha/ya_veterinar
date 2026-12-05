import { Body, Controller, Get, HttpCode, Post, Req, Res, UseGuards } from "@nestjs/common";
import type { AuthUser, PublicClinicDto } from "@vetsync/shared";
import { clientIp, header, type HttpRequest } from "../common/http";
import { RULES, RateLimit } from "../common/rate-limit";
import { AuthService } from "./auth.service";
import { AuthGuard } from "./auth.guard";
import { CurrentUser } from "./current-user";
import { clearSessionCookie, readSession, sessionCookieHeader, setSessionCookie } from "./session";

type CookieRes = { setHeader(name: string, value: string): void };

function meta(request: HttpRequest) {
  return { ip: clientIp(request), userAgent: header(request, "user-agent") };
}

@Controller("auth")
export class AuthController {
  constructor(private readonly auth: AuthService) {}

  @Post("register")
  @RateLimit(RULES.register)
  async register(
    @Body() body: unknown,
    @Req() request: HttpRequest,
    @Res({ passthrough: true }) res: CookieRes,
  ): Promise<AuthUser> {
    const { user, token } = await this.auth.register(body, meta(request));
    setSessionCookie(res, token);
    return user;
  }

  @Post("login")
  @HttpCode(200)
  @RateLimit(RULES.login)
  async login(
    @Body() body: unknown,
    @Req() request: HttpRequest,
    @Res({ passthrough: true }) res: CookieRes,
  ): Promise<AuthUser> {
    const { user, token } = await this.auth.login(body, meta(request));
    setSessionCookie(res, token);
    return user;
  }

  @Post("logout")
  @HttpCode(200)
  async logout(
    @Req() request: HttpRequest & { headers: { cookie?: string } },
    @Res({ passthrough: true }) res: CookieRes,
  ): Promise<{ ok: true }> {
    await this.auth.logout(readSession(sessionCookieHeader(request.headers.cookie)));
    clearSessionCookie(res);
    return { ok: true };
  }

  @Post("logout-all")
  @HttpCode(200)
  @UseGuards(AuthGuard)
  async logoutAll(@CurrentUser() user: AuthUser, @Res({ passthrough: true }) res: CookieRes): Promise<{ ok: true }> {
    await this.auth.logoutAll(user);
    clearSessionCookie(res);
    return { ok: true };
  }

  @Get("me")
  @UseGuards(AuthGuard)
  me(@CurrentUser() user: AuthUser): AuthUser {
    return user;
  }

  /** The caller's clinic: name and the public booking slug. */
  @Get("clinic")
  @UseGuards(AuthGuard)
  clinic(@CurrentUser() user: AuthUser): Promise<PublicClinicDto> {
    return this.auth.clinic(user);
  }
}
