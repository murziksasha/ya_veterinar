import type { NestExpressApplication } from "@nestjs/platform-express";
import helmet from "helmet";
import { sessionSecret, trustProxy, webOrigin } from "./config/env";
import { header, type HttpRequest } from "./common/http";

type Next = () => void;
type Res = { status(code: number): { json(body: unknown): void } };

const BODY_METHODS = new Set(["POST", "PUT", "PATCH", "DELETE"]);

/**
 * Rejects bodies that are not JSON. Browsers can send form-encoded and text bodies cross-site
 * without a preflight, so accepting only application/json closes that CSRF path.
 */
export function requireJson(request: HttpRequest, response: Res, next: Next): void {
  const length = Number(header(request, "content-length") || "0");
  const chunked = header(request, "transfer-encoding") !== "";
  if (BODY_METHODS.has(request.method) && (length > 0 || chunked)) {
    const type = header(request, "content-type").toLowerCase();
    if (!type.startsWith("application/json")) {
      response.status(415).json({ statusCode: 415, message: "unsupported_media_type" });
      return;
    }
  }
  next();
}

/** Shared by main.ts and the tests so both run the same hardening. */
export function configureApp(app: NestExpressApplication): NestExpressApplication {
  sessionSecret();
  app.set("trust proxy", trustProxy());
  app.disable("x-powered-by");
  app.use(helmet());
  app.use(requireJson);
  app.useBodyParser("json", { limit: "100kb" });
  app.enableCors({ origin: webOrigin(), credentials: true });
  return app;
}
