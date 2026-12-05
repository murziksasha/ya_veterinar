import { BadRequestException } from "@nestjs/common";
import { randomBytes } from "crypto";

export function recordOf(body: unknown): Record<string, unknown> {
  return body && typeof body === "object" && !Array.isArray(body) ? (body as Record<string, unknown>) : {};
}

export function text(value: unknown, max: number): string {
  return typeof value === "string" ? value.trim().slice(0, max) : "";
}

export function requiredText(value: unknown, max: number): string {
  const cleaned = text(value, max);
  if (!cleaned) {
    throw new BadRequestException("invalid_input");
  }
  return cleaned;
}

export function optionalInt(value: unknown, min: number, max: number): number {
  const parsed = typeof value === "number" ? value : typeof value === "string" && value.trim() ? Number(value) : NaN;
  if (!Number.isInteger(parsed) || parsed < min || parsed > max) {
    throw new BadRequestException("invalid_input");
  }
  return parsed;
}

/** A number within bounds, or null when the field is empty. */
export function optionalNumber(value: unknown, min: number, max: number): number | null {
  if (value === undefined || value === null || value === "") {
    return null;
  }
  const parsed = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(parsed) || parsed < min || parsed > max) {
    throw new BadRequestException("invalid_input");
  }
  return parsed;
}

export function optionalBool(value: unknown): boolean {
  if (value === undefined || value === null) {
    return false;
  }
  if (typeof value !== "boolean") {
    throw new BadRequestException("invalid_input");
  }
  return value;
}

export function parseDate(value: unknown, required: boolean): Date | null {
  if (value === undefined || value === null || value === "") {
    if (required) {
      throw new BadRequestException("invalid_input");
    }
    return null;
  }
  if (typeof value !== "string") {
    throw new BadRequestException("invalid_input");
  }
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    throw new BadRequestException("invalid_input");
  }
  return date;
}

const ZONED = /(Z|[+-]\d{2}:?\d{2})$/i;

/**
 * Instants (appointment times) must carry a zone. A bare "2030-01-01T10:00" would be read in the
 * server's zone and shift the visit, so the API rejects it.
 */
export function parseInstant(value: unknown): Date {
  if (typeof value !== "string" || !ZONED.test(value.trim())) {
    throw new BadRequestException("invalid_input");
  }
  return parseDate(value, true) as Date;
}

export function optionalEmail(value: unknown): string {
  const email = text(value, 200).toLowerCase();
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw new BadRequestException("invalid_input");
  }
  return email;
}

/** Keeps digits and a leading plus. Returns "" for empty input. */
export function normalizePhone(value: unknown): string {
  const raw = text(value, 40);
  if (!raw) {
    return "";
  }
  const digits = raw.replace(/[^\d]/g, "");
  if (digits.length < 9 || digits.length > 15) {
    throw new BadRequestException("invalid_input");
  }
  return raw.trim().startsWith("+") ? `+${digits}` : digits;
}

/** Page size for list endpoints. */
export function take(value: unknown): number {
  const parsed = Number(value);
  return Number.isInteger(parsed) && parsed > 0 ? Math.min(parsed, 200) : 50;
}

const TRANSLIT: Record<string, string> = {
  а: "a", б: "b", в: "v", г: "h", ґ: "g", д: "d", е: "e", є: "ie", ж: "zh", з: "z", и: "y", і: "i",
  ї: "i", й: "i", к: "k", л: "l", м: "m", н: "n", о: "o", п: "p", р: "r", с: "s", т: "t", у: "u",
  ф: "f", х: "kh", ц: "ts", ч: "ch", ш: "sh", щ: "shch", ь: "", ю: "iu", я: "ia", ы: "y", э: "e",
  ё: "io", ъ: "",
};

/** URL slug for the public booking page: transliterated name plus a random suffix. */
export function slugFor(name: string, suffix = randomBytes(3).toString("hex")): string {
  const base = Array.from(name.toLowerCase())
    .map((char) => TRANSLIT[char] ?? char)
    .join("")
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40)
    .replace(/-+$/g, "");
  return `${base || "clinic"}-${suffix}`;
}
