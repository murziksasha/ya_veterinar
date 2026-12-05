"use client";

import type { AppointmentDto, AuthUser } from "@vetsync/shared";
import Link from "next/link";
import { useMemo, useState } from "react";
import { Badge, PageHeader, StateView, useConfirm } from "@/components/ui";
import { errorText, label } from "@/i18n/messages";
import { api, query } from "@/lib/client-api";
import { addDays, formatDateLong, formatTime, startOfDay, startOfWeek, toDateInput } from "@/lib/format";
import { useResource } from "@/lib/hooks";
import { useAction, useWorkspace } from "@/app/[locale]/app/workspace";
import { AppointmentDialog } from "./forms";

type View = "day" | "week";

export function CalendarScreen() {
  const { tr, locale, can } = useWorkspace();
  const run = useAction();
  const confirm = useConfirm();
  const [view, setView] = useState<View>("day");
  const [anchor, setAnchor] = useState(() => startOfDay(new Date()));
  const [staffId, setStaffId] = useState("");
  const [dialog, setDialog] = useState<AppointmentDto | "new" | undefined>();

  const from = view === "day" ? anchor : startOfWeek(anchor);
  const to = addDays(from, view === "day" ? 1 : 7);
  const appointments = useResource<AppointmentDto[]>(
    `/appointments${query({ from: from.toISOString(), to: to.toISOString(), staffId })}`,
  );
  const staff = useResource<AuthUser[]>("/staff");

  const days = useMemo(() => {
    const groups = new Map<string, AppointmentDto[]>();
    for (let index = 0; index < (view === "day" ? 1 : 7); index += 1) {
      groups.set(toDateInput(addDays(from, index)), []);
    }
    for (const appointment of appointments.data ?? []) {
      groups.get(toDateInput(new Date(appointment.start)))?.push(appointment);
    }
    return [...groups.entries()];
  }, [appointments.data, from, view]);

  function shift(direction: number) {
    setAnchor((current) => addDays(current, direction * (view === "day" ? 1 : 7)));
  }

  async function setStatus(appointment: AppointmentDto, status: "done" | "cancelled") {
    if (status === "cancelled") {
      const ok = await confirm({ title: tr("cancelVisitTitle"), body: tr("cancelVisitBody"), confirmLabel: tr("cancelVisit"), danger: true });
      if (!ok) {
        return;
      }
    }
    if (await run(() => api(`/appointments/${appointment.id}`, { method: "PATCH", body: { status } }), "saved")) {
      appointments.reload();
    }
  }

  const title = view === "day" ? formatDateLong(locale, from) : `${formatDateLong(locale, from)} — ${formatDateLong(locale, addDays(to, -1))}`;

  return (
    <div className="screen">
      <PageHeader
        title={tr("navCalendar")}
        subtitle={title}
        actions={
          can("schedule") ? (
            <button type="button" className="btn btn-primary" onClick={() => setDialog("new")}>
              + {tr("newAppointment")}
            </button>
          ) : null
        }
      />
      <div className="toolbar">
        <div className="segmented" role="group" aria-label={tr("navCalendar")}>
          <button type="button" className={view === "day" ? "active" : undefined} aria-pressed={view === "day"} onClick={() => setView("day")}>
            {tr("day")}
          </button>
          <button type="button" className={view === "week" ? "active" : undefined} aria-pressed={view === "week"} onClick={() => setView("week")}>
            {tr("week")}
          </button>
        </div>
        <div className="toolbar-group">
          <button type="button" className="btn btn-secondary btn-sm" onClick={() => shift(-1)} aria-label={tr("previous")}>
            ←
          </button>
          <button type="button" className="btn btn-secondary btn-sm" onClick={() => setAnchor(startOfDay(new Date()))}>
            {tr("today")}
          </button>
          <button type="button" className="btn btn-secondary btn-sm" onClick={() => shift(1)} aria-label={tr("next")}>
            →
          </button>
          <input
            className="form-input input-sm"
            type="date"
            aria-label={tr("date")}
            value={toDateInput(anchor)}
            onChange={(event) => event.target.value && setAnchor(startOfDay(new Date(`${event.target.value}T00:00`)))}
          />
        </div>
        <select className="form-select input-sm" aria-label={tr("doctor")} value={staffId} onChange={(event) => setStaffId(event.target.value)}>
          <option value="">{tr("anyDoctor")}</option>
          {staff.data?.map((member) => (
            <option key={member.id} value={member.id}>
              {member.name}
            </option>
          ))}
        </select>
      </div>
      <StateView
        locale={locale}
        loading={appointments.loading && !appointments.data}
        error={appointments.error}
        errorText={errorText(locale, appointments.error)}
        onRetry={appointments.reload}
      >
        <div className={view === "week" ? "week-grid" : undefined}>
          {days.map(([day, items]) => (
            <section key={day} className="panel day-panel">
              {view === "week" ? <h2 className="panel-title">{formatDateLong(locale, new Date(`${day}T00:00`))}</h2> : null}
              {items.length === 0 ? (
                <div className="state state-empty">{tr("noAppointments")}</div>
              ) : (
                <ul className="agenda">
                  {items.map((appointment) => (
                    <li key={appointment.id} className={`agenda-item agenda-${appointment.status}`}>
                      <div className="agenda-time">
                        {formatTime(locale, appointment.start)}
                        <span className="muted">–{formatTime(locale, appointment.end)}</span>
                      </div>
                      <div className="agenda-main">
                        <div>
                          <Link href={`/${locale}/app/patients/${appointment.patientId}`}>
                            <strong>{appointment.patient?.name}</strong>
                          </Link>
                          <span className="muted"> · {label(locale, "species", appointment.patient?.species)}</span>
                          {appointment.source === "public" ? (
                            <>
                              {" "}
                              <Badge tone="info">{tr("publicBooking")}</Badge>
                            </>
                          ) : null}
                        </div>
                        <div className="muted small">
                          {appointment.patient?.client.name}
                          {appointment.patient?.client.phone ? ` · ${appointment.patient.client.phone}` : ""} · {appointment.staff?.name ?? tr("noDoctor")}
                        </div>
                        {appointment.note ? <div className="small">{appointment.note}</div> : null}
                      </div>
                      <div className="agenda-side">
                        <Badge tone={appointment.status === "done" ? "success" : appointment.status === "cancelled" ? "neutral" : "info"}>
                          {label(locale, "appointment", appointment.status)}
                        </Badge>
                        {can("schedule") && appointment.status === "scheduled" ? (
                          <div className="row-actions">
                            <button type="button" className="btn btn-secondary btn-sm" onClick={() => setStatus(appointment, "done")}>
                              ✓ {tr("markDone")}
                            </button>
                            <button type="button" className="btn btn-secondary btn-sm" onClick={() => setDialog(appointment)}>
                              {tr("reschedule")}
                            </button>
                            <button type="button" className="btn btn-ghost-danger btn-sm" onClick={() => setStatus(appointment, "cancelled")}>
                              {tr("cancelVisit")}
                            </button>
                          </div>
                        ) : null}
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          ))}
        </div>
      </StateView>
      {dialog ? (
        <AppointmentDialog
          open
          staff={staff.data ?? []}
          appointment={dialog === "new" ? undefined : dialog}
          initialDate={anchor}
          onClose={() => setDialog(undefined)}
          onSaved={() => {
            setDialog(undefined);
            appointments.reload();
          }}
        />
      ) : null}
    </div>
  );
}
