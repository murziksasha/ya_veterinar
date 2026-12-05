export class ApiError extends Error {
  constructor(
    readonly code: string,
    readonly status: number,
  ) {
    super(code);
  }
}

type Init = { method?: "GET" | "POST" | "PATCH" | "DELETE"; body?: unknown };

function localeFromPath(): string {
  const first = window.location.pathname.split("/").filter(Boolean)[0];
  return first === "en" ? "en" : "uk";
}

/** Browser calls go through the same-origin /v1 proxy, which forwards the session cookie. */
export async function api<T>(path: string, init: Init = {}): Promise<T> {
  let response: Response;
  try {
    response = await fetch(`/v1${path}`, {
      method: init.method ?? "GET",
      credentials: "include",
      cache: "no-store",
      headers: init.body === undefined ? undefined : { "content-type": "application/json" },
      body: init.body === undefined ? undefined : JSON.stringify(init.body),
    });
  } catch {
    throw new ApiError("network", 0);
  }
  const text = await response.text();
  let body: unknown;
  try {
    body = text ? JSON.parse(text) : undefined;
  } catch {
    body = undefined;
  }
  if (!response.ok) {
    if (response.status === 401 && !path.startsWith("/auth/") && !path.startsWith("/public/")) {
      window.location.href = `/${localeFromPath()}/login`;
    }
    const message = (body as { message?: unknown } | undefined)?.message;
    throw new ApiError(typeof message === "string" ? message : "unknown", response.status);
  }
  return body as T;
}

export function errorCode(error: unknown): string {
  return error instanceof ApiError ? error.code : "unknown";
}

export function query(params: Record<string, string | number | undefined | null>): string {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== null && value !== "") {
      search.set(key, String(value));
    }
  }
  const text = search.toString();
  return text ? `?${text}` : "";
}
