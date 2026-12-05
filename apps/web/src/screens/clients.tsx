"use client";

import type { ClientDto } from "@vetsync/shared";
import Link from "next/link";
import { useState } from "react";
import { PageHeader, StateView, useConfirm } from "@/components/ui";
import { errorText, label } from "@/i18n/messages";
import { api, query } from "@/lib/client-api";
import { useDebounced, useResource } from "@/lib/hooks";
import { useAction, useWorkspace } from "@/app/[locale]/app/workspace";
import { ClientDialog, PatientDialog } from "./forms";

export function ClientsScreen() {
  const { tr, locale, can } = useWorkspace();
  const run = useAction();
  const confirm = useConfirm();
  const [search, setSearch] = useState("");
  const q = useDebounced(search, 300);
  const clients = useResource<ClientDto[]>(`/clients${query({ q, take: 100 })}`);
  const [editing, setEditing] = useState<ClientDto | "new" | undefined>();
  const [petFor, setPetFor] = useState<ClientDto | undefined>();
  const base = `/${locale}/app`;

  async function archive(client: ClientDto) {
    const ok = await confirm({ title: tr("archiveClientTitle"), body: tr("archiveClientBody"), confirmLabel: tr("archive"), danger: true });
    if (ok && (await run(() => api(`/clients/${client.id}`, { method: "DELETE" }), "archived"))) {
      clients.reload();
    }
  }

  return (
    <div className="screen">
      <PageHeader
        title={tr("navClients")}
        actions={
          can("crmWrite") ? (
            <button type="button" className="btn btn-primary" onClick={() => setEditing("new")}>
              + {tr("newClient")}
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
          loading={clients.loading && !clients.data}
          error={clients.error}
          errorText={errorText(locale, clients.error)}
          onRetry={clients.reload}
          empty={clients.data?.length === 0}
          emptyText={q ? tr("noResults") : tr("emptyState")}
        >
          <table className="table">
            <thead>
              <tr>
                <th>{tr("name")}</th>
                <th>{tr("phone")}</th>
                <th className="hide-sm">{tr("email")}</th>
                <th>{tr("patients")}</th>
                <th className="col-actions">
                  <span className="sr-only">{tr("actions")}</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {clients.data?.map((client) => (
                <tr key={client.id}>
                  <td>
                    <strong>{client.name}</strong>
                    {client.note ? <div className="muted small">{client.note}</div> : null}
                  </td>
                  <td>{client.phone ? <a href={`tel:${client.phone}`}>{client.phone}</a> : "—"}</td>
                  <td className="hide-sm">{client.email || "—"}</td>
                  <td>
                    <div className="chips">
                      {client.patients?.length
                        ? client.patients.map((pet) => (
                            <Link key={pet.id} className="chip" href={`${base}/patients/${pet.id}`}>
                              {pet.name} <span className="muted">· {label(locale, "species", pet.species)}</span>
                            </Link>
                          ))
                        : <span className="muted small">{tr("noPets")}</span>}
                    </div>
                  </td>
                  <td className="col-actions">
                    <div className="row-actions">
                      {can("crmWrite") ? (
                        <>
                          <button type="button" className="btn btn-secondary btn-sm" onClick={() => setPetFor(client)}>
                            + {tr("addPet")}
                          </button>
                          <button type="button" className="btn btn-secondary btn-sm" onClick={() => setEditing(client)}>
                            {tr("edit")}
                          </button>
                        </>
                      ) : null}
                      {can("archive") ? (
                        <button type="button" className="btn btn-ghost-danger btn-sm" onClick={() => archive(client)}>
                          {tr("archive")}
                        </button>
                      ) : null}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </StateView>
      </section>
      {editing ? (
        <ClientDialog
          open
          client={editing === "new" ? undefined : editing}
          onClose={() => setEditing(undefined)}
          onSaved={(saved) => {
            const wasNew = editing === "new";
            setEditing(undefined);
            clients.reload();
            if (wasNew) {
              setPetFor(saved);
            }
          }}
        />
      ) : null}
      {petFor ? (
        <PatientDialog
          open
          initialClient={petFor}
          onClose={() => setPetFor(undefined)}
          onSaved={() => {
            setPetFor(undefined);
            clients.reload();
          }}
        />
      ) : null}
    </div>
  );
}
