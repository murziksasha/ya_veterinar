import { isLocale } from "@vetsync/shared";
import Link from "next/link";
import { notFound } from "next/navigation";
import { t } from "@/i18n/messages";

export default async function LandingPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  if (!isLocale(locale)) {
    notFound();
  }
  const other = locale === "uk" ? "en" : "uk";
  const features = ["featureCards", "featureSchedule", "featureBilling", "featureBooking"] as const;

  return (
    <main className="auth-shell">
      <section className="card auth-card landing-card">
        <header className="landing-header">
          <span className="landing-brand">{t(locale, "product")}</span>
          <Link href={`/${other}`} hrefLang={other} className="btn btn-secondary btn-sm">
            {other.toUpperCase()}
          </Link>
        </header>
        <div>
          <p className="landing-tagline">{t(locale, "tagline")}</p>
          <h1>{t(locale, "title")}</h1>
          <p className="muted">{t(locale, "body")}</p>
        </div>
        <ul className="feature-list">
          {features.map((key) => (
            <li key={key}>{t(locale, key)}</li>
          ))}
        </ul>
        <div className="landing-actions">
          <Link href={`/${locale}/register`} className="btn btn-primary">
            {t(locale, "register")}
          </Link>
          <Link href={`/${locale}/login`} className="btn btn-secondary">
            {t(locale, "signIn")}
          </Link>
        </div>
      </section>
    </main>
  );
}
