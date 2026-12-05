"use client";

import { SPECIES, type Locale, type PublicBookingResult, type PublicClinicDto } from "@vetsync/shared";
import { useEffect, useState, type FormEvent } from "react";
import { errorText, label, t } from "@/i18n/messages";
import { api, errorCode } from "@/lib/client-api";
import { addDays, formatDateLong, formatTime, localToInstant, toDateInput } from "@/lib/format";

export function BookForm({ locale, slug }: { locale: Locale; slug: string }) {
  const [clinic, setClinic] = useState<PublicClinicDto | null | undefined>();
  const [error, setError] = useState<string | undefined>();
  const [pending, setPending] = useState(false);
  const [booked, setBooked] = useState<PublicBookingResult | undefined>();

  useEffect(() => {
    api<PublicClinicDto>(`/public/clinics/${encodeURIComponent(slug)}`)
      .then(setClinic)
      .catch(() => setClinic(null));
  }, [slug]);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const start = localToInstant(String(form.get("date")), String(form.get("time")));
    if (!start) {
      setError(errorText(locale, "invalid_input"));
      return;
    }
    setPending(true);
    setError(undefined);
    try {
      const result = await api<PublicBookingResult>(`/public/clinics/${encodeURIComponent(slug)}/appointments`, {
        method: "POST",
        body: {
          ownerName: String(form.get("ownerName")).trim(),
          phone: String(form.get("phone")).trim(),
          petName: String(form.get("petName")).trim(),
          species: form.get("species"),
          start,
          note: String(form.get("note") ?? "").trim(),
        },
      });
      setBooked(result);
    } catch (reason) {
      setError(errorText(locale, errorCode(reason)));
    } finally {
      setPending(false);
    }
  }

  if (clinic === null) {
    return (
      <main className="auth-shell">
        <section className="card auth-card">
          <h1>{t(locale, "book")}</h1>
          <p className="form-error" role="alert">
            {t(locale, "clinicNotFound")}
          </p>
        </section>
      </main>
    );
  }

  const tomorrow = addDays(new Date(), 1);

  return (
    <main className="auth-shell">
      <section className="card auth-card">
        <header>
          <p className="landing-tagline">{clinic?.name ?? t(locale, "loading")}</p>
          <h1>{t(locale, "book")}</h1>
          <p className="muted">{t(locale, "bookIntro")}</p>
        </header>
        {booked ? (
          <div className="alert alert-success" role="status">
            <strong>{t(locale, "bookedTitle")}</strong>
            <p>{t(locale, "bookedBody", { date: formatDateLong(locale, booked.start), time: formatTime(locale, booked.start) })}</p>
          </div>
        ) : (
          <form onSubmit={onSubmit} className="form-grid">
            <label className="form-label">
              {t(locale, "ownerName")}
              <input name="ownerName" required maxLength={120} className="form-input" autoComplete="name" />
            </label>
            <label className="form-label">
              {t(locale, "phone")}
              <input name="phone" type="tel" required inputMode="tel" maxLength={40} className="form-input" autoComplete="tel" placeholder="+380 67 123 45 67" />
            </label>
            <label className="form-label">
              {t(locale, "petName")}
              <input name="petName" required maxLength={120} className="form-input" />
            </label>
            <label className="form-label">
              {t(locale, "species")}
              <select name="species" required className="form-select" defaultValue="dog">
                {SPECIES.map((species) => (
                  <option key={species} value={species}>
                    {label(locale, "species", species)}
                  </option>
                ))}
              </select>
            </label>
            <div className="form-grid-2">
              <label className="form-label">
                {t(locale, "date")}
                <input name="date" type="date" required min={toDateInput()} max={toDateInput(addDays(new Date(), 180))} defaultValue={toDateInput(tomorrow)} className="form-input" />
              </label>
              <label className="form-label">
                {t(locale, "time")}
                <input name="time" type="time" required step={900} defaultValue="10:00" className="form-input" />
              </label>
            </div>
            <label className="form-label">
              <span>
                {t(locale, "note")} <span className="muted">({t(locale, "optional")})</span>
              </span>
              <textarea name="note" maxLength={300} rows={2} className="form-textarea" />
            </label>
            {error ? (
              <p className="form-error" role="alert">
                {error}
              </p>
            ) : null}
            <button type="submit" className="btn btn-primary" disabled={pending || !clinic} aria-busy={pending}>
              {t(locale, "book")}
            </button>
          </form>
        )}
      </section>
    </main>
  );
}
