"use client";

import type { AuditEntryDto, AuthUser } from "@vetsync/shared";
import { PageHeader, StateView } from "@/components/ui";
import { errorText } from "@/i18n/messages";
import { formatDateTime, shortId } from "@/lib/format";
import { useResource } from "@/lib/hooks";
import { useWorkspace } from "@/app/[locale]/app/workspace";
import { Metrics, useOverview } from "./dashboard";

const ACTIONS: Record<string, { uk: string; en: string }> = {
  "client.create": { uk: "Створено клієнта", en: "Client created" },
  "client.update": { uk: "Змінено клієнта", en: "Client updated" },
  "client.archive": { uk: "Клієнта архівовано", en: "Client archived" },
  "patient.create": { uk: "Створено пацієнта", en: "Patient created" },
  "patient.update": { uk: "Змінено пацієнта", en: "Patient updated" },
  "patient.archive": { uk: "Пацієнта архівовано", en: "Patient archived" },
  "record.create": { uk: "Медичний запис", en: "Medical record" },
  "vaccination.create": { uk: "Вакцинація", en: "Vaccination" },
  "study.create": { uk: "Дослідження", en: "Study" },
  "appointment.create": { uk: "Запис на прийом", en: "Appointment booked" },
  "appointment.update": { uk: "Запис змінено", en: "Appointment changed" },
  "inventory.create": { uk: "Нова позиція складу", en: "Inventory item created" },
  "inventory.move": { uk: "Рух товару", en: "Stock movement" },
  "inventory.archive": { uk: "Позицію архівовано", en: "Item archived" },
  "invoice.create": { uk: "Створено рахунок", en: "Invoice created" },
  "invoice.pay": { uk: "Оплата рахунку", en: "Invoice paid" },
  "invoice.void": { uk: "Рахунок анульовано", en: "Invoice voided" },
  "invoice.fiscal": { uk: "Фіскальний чек", en: "Fiscal receipt" },
  "notification.dispatch": { uk: "Сповіщення підготовлено", en: "Notification prepared" },
  "staff.create": { uk: "Додано співробітника", en: "Team member added" },
  "staff.remove": { uk: "Видалено співробітника", en: "Team member removed" },
};

export function ReportsScreen() {
  const { tr, locale, can } = useWorkspace();
  const overview = useOverview(true);
  const audit = useResource<AuditEntryDto[]>(can("auditRead") ? "/audit" : null);
  const staff = useResource<AuthUser[]>("/staff");
  const who = (id: string) => staff.data?.find((member) => member.id === id)?.name ?? shortId(id);

  return (
    <div className="screen">
      <PageHeader title={tr("navReports")} />
      <h2 className="section-title">{tr("overview")}</h2>
      <StateView locale={locale} loading={overview.loading && !overview.data} error={overview.error} errorText={errorText(locale, overview.error)} onRetry={overview.reload}>
        {overview.data ? <Metrics overview={overview.data} /> : null}
      </StateView>
      {can("auditRead") ? (
        <>
          <h2 className="section-title">{tr("auditLog")}</h2>
          <section className="panel">
            <StateView
              locale={locale}
              loading={audit.loading && !audit.data}
              error={audit.error}
              errorText={errorText(locale, audit.error)}
              onRetry={audit.reload}
              empty={audit.data?.length === 0}
            >
              <table className="table">
                <thead>
                  <tr>
                    <th>{tr("when")}</th>
                    <th>{tr("who")}</th>
                    <th>{tr("what")}</th>
                    <th className="hide-sm">{tr("object")}</th>
                  </tr>
                </thead>
                <tbody>
                  {audit.data?.map((entry) => (
                    <tr key={entry.id}>
                      <td>{formatDateTime(locale, entry.at)}</td>
                      <td>{who(entry.actorId)}</td>
                      <td>{ACTIONS[entry.action]?.[locale] ?? entry.action}</td>
                      <td className="hide-sm">
                        <code>
                          {entry.entity} {shortId(entry.entityId)}
                        </code>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </StateView>
          </section>
        </>
      ) : null}
    </div>
  );
}
