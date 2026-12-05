"use client";

import type { PublicClinicDto, VaccinationDto } from "@vetsync/shared";
import Link from "next/link";
import { Badge, PageHeader, StateView } from "@/components/ui";
import { errorText } from "@/i18n/messages";
import { api } from "@/lib/client-api";
import { formatDate } from "@/lib/format";
import { useResource } from "@/lib/hooks";
import { useAction, useWorkspace } from "@/app/[locale]/app/workspace";

export function VaccinationsScreen() {
  const { tr, locale, can } = useWorkspace();
  const run = useAction();
  const due = useResource<VaccinationDto[]>("/vaccinations/due");
  const clinic = useResource<PublicClinicDto>("/auth/clinic");
  const now = Date.now();

  async function remind(vaccination: VaccinationDto) {
    const phone = vaccination.patient?.client.phone;
    if (!phone) {
      return;
    }
    const body = tr("reminderText", {
      pet: vaccination.patient?.name ?? "",
      vaccine: vaccination.vaccine,
      date: formatDate(locale, vaccination.nextDueAt),
      clinic: clinic.data?.name ?? "",
    });
    await run(() => api("/notifications", { method: "POST", body: { channel: "sms", destination: phone, body } }), "reminderCreated");
  }

  return (
    <div className="screen">
      <PageHeader title={tr("dueVaccinations")} />
      <section className="panel">
        <StateView
          locale={locale}
          loading={due.loading && !due.data}
          error={due.error}
          errorText={errorText(locale, due.error)}
          onRetry={due.reload}
          empty={due.data?.length === 0}
        >
          <table className="table">
            <thead>
              <tr>
                <th>{tr("patient")}</th>
                <th>{tr("vaccine")}</th>
                <th>{tr("nextDueAt")}</th>
                <th className="hide-sm">{tr("client")}</th>
                <th className="col-actions">
                  <span className="sr-only">{tr("actions")}</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {due.data?.map((vaccination) => {
                const overdue = vaccination.nextDueAt ? new Date(vaccination.nextDueAt).getTime() < now : false;
                return (
                  <tr key={vaccination.id}>
                    <td>
                      <Link href={`/${locale}/app/patients/${vaccination.patientId}`}>
                        <strong>{vaccination.patient?.name}</strong>
                      </Link>
                    </td>
                    <td>{vaccination.vaccine}</td>
                    <td>
                      {formatDate(locale, vaccination.nextDueAt)}{" "}
                      <Badge tone={overdue ? "danger" : "warning"}>{overdue ? tr("overdue") : tr("dueSoon")}</Badge>
                    </td>
                    <td className="hide-sm">
                      {vaccination.patient?.client.name}
                      {vaccination.patient?.client.phone ? <div className="muted small">{vaccination.patient.client.phone}</div> : null}
                    </td>
                    <td className="col-actions">
                      {can("notify") && vaccination.patient?.client.phone ? (
                        <button type="button" className="btn btn-secondary btn-sm" onClick={() => remind(vaccination)}>
                          {tr("remind")}
                        </button>
                      ) : null}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </StateView>
      </section>
    </div>
  );
}
