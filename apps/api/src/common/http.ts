export type HttpRequest = {
  method: string;
  ip?: string;
  headers: Record<string, string | string[] | undefined>;
  user?: unknown;
  sessionId?: string;
};

/** Client address as resolved by Express with the configured trust proxy setting. */
export function clientIp(request: HttpRequest): string {
  return request.ip ?? "unknown";
}

export function header(request: HttpRequest, name: string): string {
  const value = request.headers[name];
  return Array.isArray(value) ? value.join(",") : (value ?? "");
}
