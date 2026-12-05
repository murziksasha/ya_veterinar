import type { Locale } from "@vetsync/shared";

const TAGS: Record<Locale, string> = { uk: "uk-UA", en: "en-GB" };

function asDate(value: string | Date | null | undefined): Date | undefined {
  if (!value) {
    return undefined;
  }
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? undefined : date;
}

export function formatDate(locale: Locale, value: string | Date | null | undefined): string {
  const date = asDate(value);
  return date ? new Intl.DateTimeFormat(TAGS[locale], { day: "2-digit", month: "2-digit", year: "numeric" }).format(date) : "—";
}

export function formatDateLong(locale: Locale, value: string | Date | null | undefined): string {
  const date = asDate(value);
  return date
    ? new Intl.DateTimeFormat(TAGS[locale], { weekday: "long", day: "numeric", month: "long", year: "numeric" }).format(date)
    : "—";
}

export function formatTime(locale: Locale, value: string | Date | null | undefined): string {
  const date = asDate(value);
  return date ? new Intl.DateTimeFormat(TAGS[locale], { hour: "2-digit", minute: "2-digit" }).format(date) : "—";
}

export function formatDateTime(locale: Locale, value: string | Date | null | undefined): string {
  const date = asDate(value);
  return date ? `${formatDate(locale, date)} ${formatTime(locale, date)}` : "—";
}

/** Amounts are stored in kopiykas. */
export function formatMoney(locale: Locale, kop: number): string {
  return new Intl.NumberFormat(TAGS[locale], { style: "currency", currency: "UAH", currencyDisplay: "narrowSymbol", minimumFractionDigits: 2 }).format(kop / 100);
}

export function formatNumber(locale: Locale, value: number): string {
  return new Intl.NumberFormat(TAGS[locale], { maximumFractionDigits: 2 }).format(value);
}

/** "₴ 12,50" typed by a person -> 1250 kopiykas. */
export function parseMoney(value: string): number | undefined {
  const normalized = value.replace(/\s|₴/g, "").replace(",", ".");
  if (!/^\d+(\.\d{1,2})?$/.test(normalized)) {
    return undefined;
  }
  return Math.round(Number(normalized) * 100);
}

function pad(value: number): string {
  return String(value).padStart(2, "0");
}

/** yyyy-mm-dd in the browser's zone, for <input type="date">. */
export function toDateInput(value: Date = new Date()): string {
  return `${value.getFullYear()}-${pad(value.getMonth() + 1)}-${pad(value.getDate())}`;
}

export function toTimeInput(value: Date): string {
  return `${pad(value.getHours())}:${pad(value.getMinutes())}`;
}

/**
 * Turns a local date and time from form inputs into an ISO instant with the zone resolved by the
 * browser, so the API stores the moment the person meant.
 */
export function localToInstant(date: string, time: string): string | undefined {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !/^\d{2}:\d{2}$/.test(time)) {
    return undefined;
  }
  const [year, month, day] = date.split("-").map(Number);
  const [hour, minute] = time.split(":").map(Number);
  const local = new Date(year, month - 1, day, hour, minute, 0, 0);
  return Number.isNaN(local.getTime()) ? undefined : local.toISOString();
}

export function startOfDay(value: Date): Date {
  return new Date(value.getFullYear(), value.getMonth(), value.getDate());
}

export function addDays(value: Date, days: number): Date {
  const copy = new Date(value);
  copy.setDate(copy.getDate() + days);
  return copy;
}

/** Monday-based week start in the browser's zone. */
export function startOfWeek(value: Date): Date {
  const day = startOfDay(value);
  const shift = (day.getDay() + 6) % 7;
  return addDays(day, -shift);
}

export function ageParts(birthDate: string | null | undefined, now = new Date()): { years: number; months: number } | undefined {
  const date = asDate(birthDate);
  if (!date || date > now) {
    return undefined;
  }
  let months = (now.getFullYear() - date.getFullYear()) * 12 + (now.getMonth() - date.getMonth());
  if (now.getDate() < date.getDate()) {
    months -= 1;
  }
  return { years: Math.floor(months / 12), months: months % 12 };
}

export function shortId(id: string): string {
  return id.slice(-6).toUpperCase();
}
