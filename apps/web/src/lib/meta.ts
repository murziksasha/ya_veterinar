import { isLocale } from "@vetsync/shared";
import type { Metadata } from "next";
import { t, type MessageKey } from "@/i18n/messages";

/** Per-page <title> in the page's language. */
export function pageMeta(key: MessageKey) {
  return async ({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> => {
    const { locale } = await params;
    return { title: isLocale(locale) ? t(locale, key) : t("uk", key) };
  };
}
