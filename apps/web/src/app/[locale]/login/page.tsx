import { isLocale } from "@vetsync/shared";
import { notFound } from "next/navigation";
import { t } from "@/i18n/messages";
import { pageMeta } from "@/lib/meta";
import { AuthForm } from "../auth-form";

export const generateMetadata = pageMeta("signIn");

export default async function LoginPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  if (!isLocale(locale)) {
    notFound();
  }
  return (
    <main className="auth-shell">
      <section className="card auth-card">
        <h1>{t(locale, "signIn")}</h1>
        <AuthForm locale={locale} mode="login" />
        <p className="auth-switch">
          <a href={`/${locale}/register`}>{t(locale, "needAccount")}</a>
        </p>
      </section>
    </main>
  );
}
