import { describe, expect, it } from "vitest";
import { addDays, ageParts, formatMoney, localToInstant, parseMoney, shortId, startOfWeek, toDateInput } from "../src/lib/format";
import { ALL_MESSAGES, errorText, label, t } from "../src/i18n/messages";
import { API_ERRORS, APPOINTMENT_STATUSES, INVOICE_STATUSES, PAYMENT_METHODS, SPECIES, STAFF_ROLES } from "@vetsync/shared";

describe("format", () => {
  it("converts local form input to an instant in the browser zone", () => {
    const iso = localToInstant("2026-03-01", "09:30");
    expect(iso).toBe(new Date(2026, 2, 1, 9, 30).toISOString());
    expect(localToInstant("2026-03-01", "")).toBeUndefined();
    expect(localToInstant("bad", "09:30")).toBeUndefined();
  });

  it("parses and formats hryvnias", () => {
    expect(parseMoney("12,50")).toBe(1250);
    expect(parseMoney("₴ 1 200")).toBe(120000);
    expect(parseMoney("1.999")).toBeUndefined();
    expect(parseMoney("abc")).toBeUndefined();
    expect(formatMoney("uk", 110000)).toContain("₴");
    expect(formatMoney("en", 110000)).toContain("1,100.00");
  });

  it("computes ages, weeks and ids", () => {
    expect(ageParts("2020-01-15", new Date(2026, 0, 20))).toEqual({ years: 6, months: 0 });
    expect(ageParts("2025-11-20", new Date(2026, 0, 10))).toEqual({ years: 0, months: 1 });
    expect(ageParts(null)).toBeUndefined();
    expect(ageParts("2999-01-01")).toBeUndefined();
    expect(startOfWeek(new Date(2026, 11, 6)).getDay()).toBe(1);
    expect(toDateInput(addDays(new Date(2026, 0, 31), 1))).toBe("2026-02-01");
    expect(shortId("abcdefghijk")).toBe("FGHIJK");
  });
});

describe("i18n", () => {
  it("has the same keys and no empty strings in both languages", () => {
    expect(Object.keys(ALL_MESSAGES.en).sort()).toEqual(Object.keys(ALL_MESSAGES.uk).sort());
    for (const locale of ["uk", "en"] as const) {
      for (const [key, value] of Object.entries(ALL_MESSAGES[locale])) {
        expect(value.trim(), `${locale}.${key}`).not.toBe("");
      }
    }
  });

  it("translates every enum value and API error", () => {
    for (const locale of ["uk", "en"] as const) {
      for (const role of STAFF_ROLES) expect(label(locale, "role", role)).not.toBe(role);
      for (const status of APPOINTMENT_STATUSES) expect(label(locale, "appointment", status)).not.toBe(status);
      for (const status of INVOICE_STATUSES) expect(label(locale, "invoice", status)).not.toBe(status);
      for (const method of PAYMENT_METHODS) expect(label(locale, "method", method)).not.toBe(method);
      for (const species of SPECIES) expect(label(locale, "species", species)).not.toBe(species);
      for (const code of API_ERRORS) expect(errorText(locale, code)).not.toBe(errorText(locale, "unknown"));
    }
    expect(label("uk", "species", "dragon")).toBe("dragon");
    expect(label("uk", "species", "")).toBe("—");
    expect(errorText("en", "weird")).toBe(ALL_MESSAGES.en["error.unknown"]);
    expect(t("uk", "minutes", { n: 30 })).toBe("30 хв");
    expect(t("en", "bookedBody", { date: "Monday" })).toBe("See you on Monday at {time}.");
  });

  it("has no subscription wording left", () => {
    const text = JSON.stringify(ALL_MESSAGES).toLowerCase();
    for (const word of ["тариф", "підписк", "trial", "subscription", "pro plan"]) {
      expect(text).not.toContain(word);
    }
  });
});
