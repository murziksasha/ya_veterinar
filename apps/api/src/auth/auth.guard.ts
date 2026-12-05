import { CanActivate, ExecutionContext, ForbiddenException, Injectable, UnauthorizedException } from "@nestjs/common";
import { Reflector } from "@nestjs/core";
import { can, type Permission } from "@vetsync/shared";
import { PERMISSION_KEY } from "../common/permissions";
import type { HttpRequest } from "../common/http";
import { AuthService } from "./auth.service";
import { readSession, sessionCookieHeader } from "./session";

/**
 * Requires a live session, then checks the route permission (`@Allow`).
 * Routes without `@Allow` are open to every signed-in role.
 */
@Injectable()
export class AuthGuard implements CanActivate {
  constructor(
    private readonly auth: AuthService,
    private readonly reflector: Reflector,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<HttpRequest & { headers: { cookie?: string } }>();
    const claims = readSession(sessionCookieHeader(request.headers.cookie));
    if (!claims) {
      throw new UnauthorizedException("invalid_credentials");
    }
    const user = await this.auth.resolve(claims);
    request.user = user;
    request.sessionId = claims.sid;
    const permission = this.reflector.getAllAndOverride<Permission | undefined>(PERMISSION_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (permission && !can(user.role, permission)) {
      throw new ForbiddenException("forbidden");
    }
    return true;
  }
}
