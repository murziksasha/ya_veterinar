"use client";

import type { AppointmentDto, OverviewDto, PublicClinicDto } from "@vetsync/shared";
import Link from "next/link";
import { useMemo, useState } from "react";
import { Badge, PageHeader, StateView, useToast } from "@/components/ui";
import { errorText, label } from "@/i18n/messages";
import { query } from "@/lib/client-api";
import { addDays, formatDateLong, formatMoney, formatTime, startOfDay } from "@/lib/format";
import { useResource } from "@/lib/hooks";
import { useWorkspace } from "@/app/[locale]/app/workspace";

export function Metrics({ overview }: { overview: OverviewDto }) {
  const { tr, locale } = useWorkspace();
  const base = `/${locale}/app`;
  const cards: Array<{ label: string; value: string; href?: string; tone?: "warning" }> = [
    { label: tr("todayVisits"), value: String(overview.todayVisits), href: `${base}/calendar` },
    { label: tr("upcomingVisits"), value: String(overview.scheduled), href: `${base}/calendar` },
    { label: tr("clientsCount"), value: String(overview.clients), href: `${base}/clients` },
    { label: tr("patientsCount"), value: String(overview.patients), href: `${base}/patients` },
    { label: tr("dueVaccinations"), value: String(overview.dueVaccinations), href: `${base}/vaccinations`, tone: overview.dueVaccinations ? "warning" : undefined },
    { label: tr("lowStock"), value: String(overview.lowStock), href: `${base}/inventory`, tone: overview.lowStock ? "warning" : undefined },
    { label: tr("unpaidInvoices"), value: String(overview.unpaidInvoices), href: `${base}/invoices` },
    { label: tr("revenue"), value: formatMoney(locale, overview.revenueKop) },
  ];
  return (
    <div className="metrics-grid">
      {cards.map((card) => {
        const content = (
          <>
            <span className="metric-label">{card.label}</span>
            <span className="metric-value">{card.value}</span>
          </>
        );
        return card.href ? (
          <Link key={card.label} href={card.href} className={`metric-card${card.tone ? " metric-warning" : ""}`}>
            {content}
          </Link>
        ) : (
          <div key={card.label} className="metric-card">
            {content}
          </div>
        );
      })}
    </div>
  );
}

export function useOverview(enabled: boolean) {
  const [range] = useState(() => {
    const start = startOfDay(new Date());
    return { dayStart: start.toISOString(), dayEnd: addDays(start, 1).toISOString() };
  });
  return useResource<OverviewDto>(enabled ? `/bi/overview${query(range)}` : null);
}

export function BookingLink() {
  const { tr } = useWorkspace();
  const toast = useToast();
  const clinic = useResource<PublicClinicDto>("/auth/clinic");
  const { locale } = useWorkspace();
  const url = useMemo(
    () => (clinic.data && typeof window !== "undefined" ? `${window.location.origin}/${locale}/book/${clinic.data.slug}` : ""),
    [clinic.data, locale],
  );
  if (!url) {
    return null;
  }
  return (
    <section className="panel">
      <h2 className="panel-title">{tr("bookingLink")}</h2>
      <div className="copy-row">
        <input className="form-input" readOnly value={url} aria-label={tr("bookingLink")} onFocus={(event) => event.target.select()} />
        <button
          type="button"
          className="btn btn-secondary"
          onClick={() => navigator.clipboard?.writeText(url).then(() => toast("success", tr("copied")))}
        >
          {tr("copy")}
        </button>
      </div>
    </section>
  );
}

export function DashboardScreen() {
  const { tr, locale, user, can } = useWorkspace();
  const overview = useOverview(can("reports"));
  const [range] = useState(() => {
    const start = startOfDay(new Date());
    return { from: start.toISOString(), to: addDays(start, 1).toISOString() };
  });
  const today = useResource<AppointmentDto[]>(`/appointments${query(range)}`);
  const base = `/${locale}/app`;

  return (
    <div className="screen">
      <PageHeader title={`${tr("navDashboard")} · ${user.name}`} subtitle={formatDateLong(locale, new Date())} />
      {can("reports") ? (
        <StateView locale={locale} loading={overview.loading && !overview.data} error={overview.error} errorText={errorText(locale, overview.error)} onRetry={overview.reload}>
          {overview.data ? <Metrics overview={overview.data} /> : null}
        </StateView>
      ) : null}
      <div className="dashboard-grid">
        <section className="panel">
          <div className="panel-head">
            <h2 className="panel-title">{tr("todaySchedule")}</h2>
            <Link href={`${base}/calendar`} className="btn btn-secondary btn-sm">
              {tr("navCalendar")} →
            </Link>
          </div>
          <StateView
            locale={locale}
            loading={today.loading && !today.data}
            error={today.error}
            errorText={errorText(locale, today.error)}
            onRetry={today.reload}
            empty={today.data?.length === 0}
            emptyText={tr("noAppointments")}
          >
            <ul className="agenda">
              {today.data?.map((appointment) => (
                <li key={appointment.id} className={`agenda-item agenda-${appointment.status}`}>
                  <div className="agenda-time">{formatTime(locale, appointment.start)}</div>
                  <div className="agenda-main">
                    <Link href={`${base}/patients/${appointment.patientId}`}>
                      <strong>{appointment.patient?.name}</strong>
                    </Link>
                    <div className="muted small">
                      {appointment.patient?.client.name} · {appointment.staff?.name ?? tr("noDoctor")}
                    </div>
                  </div>
                  <Badge tone={appointment.status === "done" ? "success" : appointment.status === "cancelled" ? "neutral" : "info"}>
                    {label(locale, "appointment", appointment.status)}
                  </Badge>
                </li>
              ))}
            </ul>
          </StateView>
        </section>
        <section className="panel">
          <h2 className="panel-title">{tr("quickActions")}</h2>
          <div className="quick-actions">
            {can("crmWrite") ? (
              <Link className="btn btn-secondary" href={`${base}/clients`}>
                + {tr("newClient")}
              </Link>
            ) : null}
            {can("schedule") ? (
              <Link className="btn btn-secondary" href={`${base}/calendar`}>
                + {tr("newAppointment")}
              </Link>
            ) : null}
            {can("invoiceCreate") ? (
              <Link className="btn btn-secondary" href={`${base}/invoices`}>
                + {tr("newInvoice")}
              </Link>
            ) : null}
            <Link className="btn btn-secondary" href={`${base}/vaccinations`}>
              {tr("dueVaccinations")}
            </Link>
          </div>
        </section>
      </div>
      <BookingLink />
    </div>
  );
}
