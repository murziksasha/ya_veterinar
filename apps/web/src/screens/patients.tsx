"use client";

import type { PatientDto } from "@vetsync/shared";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Badge, PageHeader, StateView } from "@/components/ui";
import { errorText, label } from "@/i18n/messages";
import { query } from "@/lib/client-api";
import { ageParts } from "@/lib/format";
import { useDebounced, useResource } from "@/lib/hooks";
import { useWorkspace } from "@/app/[locale]/app/workspace";
import { PatientDialog } from "./forms";

export function useAge() {
  const { tr } = useWorkspace();
  return (birthDate: string | null) => {
    const age = ageParts(birthDate);
    if (!age) {
      return "—";
    }
    return age.years > 0 ? tr("ageYears", { n: age.years }) : tr("ageMonths", { n: age.months });
  };
}

export function PatientsScreen() {
  const { tr, locale, can } = useWorkspace();
  const router = useRouter();
  const [search, setSearch] = useState("");
  const q = useDebounced(search, 300);
  const patients = useResource<PatientDto[]>(`/patients${query({ q, take: 100 })}`);
  const [creating, setCreating] = useState(false);
  const age = useAge();
  const base = `/${locale}/app/patients`;

  return (
    <div className="screen">
      <PageHeader
        title={tr("navPatients")}
        actions={
          can("crmWrite") ? (
            <button type="button" className="btn btn-primary" onClick={() => setCreating(true)}>
              + {tr("newPatient")}
            </button>
          ) : null
        }
      />
      <div className="toolbar">
        <input
          className="form-input search-input"
          type="search"
          aria-label={tr("search")}
          placeholder={tr("searchPlaceholder")}
          value={search}
          onChange={(event) => setSearch(event.target.value)}
        />
      </div>
      <section className="panel">
        <StateView
          locale={locale}
          loading={patients.loading && !patients.data}
          error={patients.error}
          errorText={errorText(locale, patients.error)}
          onRetry={patients.reload}
          empty={patients.data?.length === 0}
          emptyText={q ? tr("noResults") : tr("emptyState")}
        >
          <table className="table table-hover">
            <thead>
              <tr>
                <th>{tr("name")}</th>
                <th>{tr("species")}</th>
                <th className="hide-sm">{tr("breed")}</th>
                <th className="hide-sm">{tr("age")}</th>
                <th>{tr("client")}</th>
              </tr>
            </thead>
            <tbody>
              {patients.data?.map((patient) => (
                <tr key={patient.id} onClick={() => router.push(`${base}/${patient.id}`)}>
                  <td>
                    <Link href={`${base}/${patient.id}`} onClick={(event) => event.stopPropagation()}>
                      <strong>{patient.name}</strong>
                    </Link>
                    {patient.allergies ? (
                      <>
                        {" "}
                        <Badge tone="danger">{tr("allergies")}</Badge>
                      </>
                    ) : null}
                  </td>
                  <td>{label(locale, "species", patient.species)}</td>
                  <td className="hide-sm">{patient.breed || "—"}</td>
                  <td className="hide-sm">{age(patient.birthDate)}</td>
                  <td>
                    {patient.client?.name}
                    {patient.client?.phone ? <div className="muted small">{patient.client.phone}</div> : null}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </StateView>
      </section>
      {creating ? (
        <PatientDialog
          open
          onClose={() => setCreating(false)}
          onSaved={(saved) => {
            setCreating(false);
            router.push(`${base}/${saved.id}`);
          }}
        />
      ) : null}
    </div>
  );
}
