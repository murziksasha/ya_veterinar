"use client";

import { DIAGNOSTIC_SOURCES, type AuthUser, type PatientDetailDto } from "@vetsync/shared";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type FormEvent, type ReactNode } from "react";
import { Badge, Field, Modal, PageHeader, StateView, Tabs, useConfirm } from "@/components/ui";
import { errorText, label } from "@/i18n/messages";
import { api } from "@/lib/client-api";
import { formatDate, formatDateTime, formatNumber, formatTime, toDateInput } from "@/lib/format";
import { useResource } from "@/lib/hooks";
import { useAction, useWorkspace } from "@/app/[locale]/app/workspace";
import { AppointmentDialog, PatientDialog } from "./forms";
import { useAge } from "./patients";

type Tab = "overview" | "records" | "vaccines" | "studies" | "visits";
type Dialog = "edit" | "record" | "vaccine" | "study" | "visit" | undefined;

export function PatientCardScreen({ id }: { id: string }) {
  const { tr, locale, can } = useWorkspace();
  const router = useRouter();
  const run = useAction();
  const confirm = useConfirm();
  const card = useResource<PatientDetailDto>(`/patients/${id}`);
  const staff = useResource<AuthUser[]>("/staff");
  const [tab, setTab] = useState<Tab>("overview");
  const [dialog, setDialog] = useState<Dialog>();
  const age = useAge();
  const patient = card.data;
  const staffName = (staffId: string | null | undefined) => staff.data?.find((member) => member.id === staffId)?.name ?? "—";

  function closeAndReload() {
    setDialog(undefined);
    card.reload();
  }

  async function archive() {
    const ok = await confirm({ title: tr("archivePatientTitle"), body: tr("archivePatientBody"), confirmLabel: tr("archive"), danger: true });
    if (ok && (await run(() => api(`/patients/${id}`, { method: "DELETE" }), "archived"))) {
      router.push(`/${locale}/app/patients`);
    }
  }

  const now = Date.now();
  const upcoming = patient?.visits.filter((visit) => visit.status === "scheduled" && new Date(visit.start).getTime() >= now).at(-1);
  const lastVisit = patient?.visits.find((visit) => visit.status === "done");
  const dueVaccines = patient?.vaccines.filter((vaccine) => vaccine.nextDueAt && new Date(vaccine.nextDueAt).getTime() < now + 14 * 86400000) ?? [];

  return (
    <div className="screen">
      <StateView
        locale={locale}
        loading={card.loading && !patient}
        error={card.error}
        errorText={errorText(locale, card.error)}
        onRetry={card.reload}
      >
        {patient ? (
          <>
            <nav className="breadcrumbs no-print" aria-label="breadcrumbs">
              <Link href={`/${locale}/app/patients`}>{tr("navPatients")}</Link> / <span>{patient.name}</span>
            </nav>
            <PageHeader
              title={patient.name}
              subtitle={
                <>
                  {label(locale, "species", patient.species)}
                  {patient.breed ? ` · ${patient.breed}` : ""}
                  {patient.sex ? ` · ${label(locale, "sex", patient.sex)}` : ""}
                  {patient.birthDate ? ` · ${age(patient.birthDate)}` : ""}
                  {patient.weightKg !== null ? ` · ${formatNumber(locale, patient.weightKg)} ${tr("kg")}` : ""}
                </>
              }
              actions={
                <div className="page-actions no-print">
                  {can("schedule") ? (
                    <button type="button" className="btn btn-primary" onClick={() => setDialog("visit")}>
                      + {tr("newAppointment")}
                    </button>
                  ) : null}
                  {can("crmWrite") ? (
                    <button type="button" className="btn btn-secondary" onClick={() => setDialog("edit")}>
                      {tr("edit")}
                    </button>
                  ) : null}
                  <button type="button" className="btn btn-secondary" onClick={() => window.print()}>
                    {tr("print")}
                  </button>
                  {can("archive") ? (
                    <button type="button" className="btn btn-ghost-danger" onClick={archive}>
                      {tr("archive")}
                    </button>
                  ) : null}
                </div>
              }
            />
            {patient.allergies ? (
              <div className="alert alert-danger" role="note">
                {tr("allergyWarning", { list: patient.allergies })}
              </div>
            ) : null}
            <section className="panel patient-summary">
              <dl className="kv-grid">
                <Kv k={tr("client")}>
                  <strong>{patient.client.name}</strong>
                  {patient.client.phone ? (
                    <>
                      {" · "}
                      <a href={`tel:${patient.client.phone}`}>{patient.client.phone}</a>
                    </>
                  ) : null}
                </Kv>
                <Kv k={tr("birthDate")}>{formatDate(locale, patient.birthDate)}</Kv>
                <Kv k={tr("color")}>{patient.color || "—"}</Kv>
                <Kv k={tr("microchip")}>{patient.microchip || "—"}</Kv>
                <Kv k={tr("neutered")}>{patient.neutered ? tr("yes") : tr("no")}</Kv>
                <Kv k={tr("nextVisit")}>{upcoming ? formatDateTime(locale, upcoming.start) : "—"}</Kv>
              </dl>
            </section>
            <Tabs<Tab>
              label={patient.name}
              value={tab}
              onChange={setTab}
              tabs={[
                { id: "overview", label: tr("tabOverview") },
                { id: "records", label: tr("tabRecords"), count: patient.records.length },
                { id: "vaccines", label: tr("tabVaccinations"), count: patient.vaccines.length },
                { id: "studies", label: tr("tabStudies"), count: patient.studies.length },
                { id: "visits", label: tr("tabVisits"), count: patient.visits.length },
              ]}
            />
            <section className="panel" role="tabpanel">
              {tab === "overview" ? (
                <div className="overview-grid">
                  <div>
                    <h3 className="panel-title">{tr("lastVisit")}</h3>
                    <p>{lastVisit ? `${formatDateTime(locale, lastVisit.start)} · ${lastVisit.staff?.name ?? tr("noDoctor")}` : "—"}</p>
                    <h3 className="panel-title">{tr("tabRecords")}</h3>
                    {patient.records[0] ? (
                      <p>
                        {formatDate(locale, patient.records[0].at)}: {patient.records[0].diagnosis || patient.records[0].complaint}
                      </p>
                    ) : (
                      <p className="muted">{tr("emptyState")}</p>
                    )}
                  </div>
                  <div>
                    <h3 className="panel-title">{tr("dueVaccinations")}</h3>
                    {dueVaccines.length ? (
                      <ul className="plain-list">
                        {dueVaccines.map((vaccine) => (
                          <li key={vaccine.id}>
                            {vaccine.vaccine} — {formatDate(locale, vaccine.nextDueAt)}{" "}
                            <Badge tone={new Date(vaccine.nextDueAt as string).getTime() < now ? "danger" : "warning"}>
                              {new Date(vaccine.nextDueAt as string).getTime() < now ? tr("overdue") : tr("dueSoon")}
                            </Badge>
                          </li>
                        ))}
                      </ul>
                    ) : (
                      <p className="muted">{tr("none")}</p>
                    )}
                  </div>
                </div>
              ) : null}
              {tab === "records" ? (
                <TabList
                  addLabel={can("medicalWrite") ? tr("addRecord") : undefined}
                  onAdd={() => setDialog("record")}
                  empty={patient.records.length === 0}
                >
                  {patient.records.map((record) => (
                    <article key={record.id} className="timeline-item">
                      <header>
                        <strong>{formatDateTime(locale, record.at)}</strong>
                        <span className="muted"> · {staffName(record.authorId)}</span>
                      </header>
                      <dl className="kv-list">
                        <Kv k={tr("complaint")}>{record.complaint}</Kv>
                        {record.findings ? <Kv k={tr("findings")}>{record.findings}</Kv> : null}
                        {record.diagnosis ? <Kv k={tr("diagnosis")}>{record.diagnosis}</Kv> : null}
                        {record.treatment ? <Kv k={tr("treatment")}>{record.treatment}</Kv> : null}
                      </dl>
                    </article>
                  ))}
                </TabList>
              ) : null}
              {tab === "vaccines" ? (
                <TabList
                  addLabel={can("medicalWrite") ? tr("addVaccination") : undefined}
                  onAdd={() => setDialog("vaccine")}
                  empty={patient.vaccines.length === 0}
                >
                  <table className="table">
                    <thead>
                      <tr>
                        <th>{tr("vaccine")}</th>
                        <th>{tr("givenAt")}</th>
                        <th>{tr("nextDueAt")}</th>
                        <th className="hide-sm">{tr("batch")}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {patient.vaccines.map((vaccine) => (
                        <tr key={vaccine.id}>
                          <td>{vaccine.vaccine}</td>
                          <td>{formatDate(locale, vaccine.givenAt)}</td>
                          <td>{formatDate(locale, vaccine.nextDueAt)}</td>
                          <td className="hide-sm">{vaccine.batch || "—"}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </TabList>
              ) : null}
              {tab === "studies" ? (
                <TabList
                  addLabel={can("medicalWrite") ? tr("addStudy") : undefined}
                  onAdd={() => setDialog("study")}
                  empty={patient.studies.length === 0}
                >
                  <table className="table">
                    <thead>
                      <tr>
                        <th>{tr("studyTitle")}</th>
                        <th>{tr("modality")}</th>
                        <th className="hide-sm">{tr("source")}</th>
                        <th className="hide-sm">{tr("fileName")}</th>
                        <th>{tr("date")}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {patient.studies.map((study) => (
                        <tr key={study.id}>
                          <td>{study.title}</td>
                          <td>{study.modality || "—"}</td>
                          <td className="hide-sm">{label(locale, "source", study.source)}</td>
                          <td className="hide-sm">{study.fileName || "—"}</td>
                          <td>{formatDate(locale, study.createdAt)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </TabList>
              ) : null}
              {tab === "visits" ? (
                <TabList
                  addLabel={can("schedule") ? tr("newAppointment") : undefined}
                  onAdd={() => setDialog("visit")}
                  empty={patient.visits.length === 0}
                >
                  <table className="table">
                    <thead>
                      <tr>
                        <th>{tr("date")}</th>
                        <th>{tr("doctor")}</th>
                        <th>{tr("note")}</th>
                        <th>{tr("status")}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {patient.visits.map((visit) => (
                        <tr key={visit.id}>
                          <td>
                            {formatDate(locale, visit.start)} {formatTime(locale, visit.start)}–{formatTime(locale, visit.end)}
                          </td>
                          <td>{visit.staff?.name ?? tr("noDoctor")}</td>
                          <td>{visit.note || "—"}</td>
                          <td>
                            <Badge tone={visit.status === "done" ? "success" : visit.status === "cancelled" ? "neutral" : "info"}>
                              {label(locale, "appointment", visit.status)}
                            </Badge>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </TabList>
              ) : null}
            </section>
            {dialog === "edit" ? (
              <PatientDialog open patient={patient} onClose={() => setDialog(undefined)} onSaved={closeAndReload} />
            ) : null}
            {dialog === "visit" ? (
              <AppointmentDialog
                open
                staff={staff.data ?? []}
                initialPatient={{ id: patient.id, name: patient.name, species: patient.species, client: patient.client }}
                onClose={() => setDialog(undefined)}
                onSaved={closeAndReload}
              />
            ) : null}
            {dialog === "record" ? <RecordDialog patientId={patient.id} onClose={() => setDialog(undefined)} onSaved={closeAndReload} /> : null}
            {dialog === "vaccine" ? <VaccineDialog patientId={patient.id} onClose={() => setDialog(undefined)} onSaved={closeAndReload} /> : null}
            {dialog === "study" ? <StudyDialog patientId={patient.id} onClose={() => setDialog(undefined)} onSaved={closeAndReload} /> : null}
          </>
        ) : null}
      </StateView>
    </div>
  );
}

function Kv({ k, children }: { k: string; children: ReactNode }) {
  return (
    <div className="kv">
      <dt>{k}</dt>
      <dd>{children}</dd>
    </div>
  );
}

function TabList({ addLabel, onAdd, empty, children }: { addLabel?: string; onAdd: () => void; empty: boolean; children: ReactNode }) {
  const { tr } = useWorkspace();
  return (
    <div>
      {addLabel ? (
        <div className="tab-toolbar no-print">
          <button type="button" className="btn btn-primary btn-sm" onClick={onAdd}>
            + {addLabel}
          </button>
        </div>
      ) : null}
      {empty ? <div className="state state-empty">{tr("emptyState")}</div> : children}
    </div>
  );
}

function useSubmit(path: string, onSaved: () => void) {
  const run = useAction();
  const [pending, setPending] = useState(false);
  async function submit(body: unknown) {
    setPending(true);
    const ok = await run(() => api(path, { method: "POST", body }), "saved");
    setPending(false);
    if (ok) {
      onSaved();
    }
  }
  return { pending, submit };
}

function DialogFooter({ onClose, pending, formId }: { onClose: () => void; pending: boolean; formId: string }) {
  const { tr } = useWorkspace();
  return (
    <>
      <button type="button" className="btn btn-secondary" onClick={onClose}>
        {tr("cancel")}
      </button>
      <button type="submit" form={formId} className="btn btn-primary" disabled={pending} aria-busy={pending}>
        {tr("save")}
      </button>
    </>
  );
}

function field(form: FormData, name: string): string {
  return String(form.get(name) ?? "").trim();
}

function RecordDialog({ patientId, onClose, onSaved }: { patientId: string; onClose: () => void; onSaved: () => void }) {
  const { tr, locale } = useWorkspace();
  const { pending, submit } = useSubmit(`/patients/${patientId}/records`, onSaved);
  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    void submit({
      complaint: field(form, "complaint"),
      findings: field(form, "findings"),
      diagnosis: field(form, "diagnosis"),
      treatment: field(form, "treatment"),
    });
  }
  return (
    <Modal open wide onClose={onClose} title={tr("addRecord")} footer={<DialogFooter onClose={onClose} pending={pending} formId="record-form" />}>
      <form id="record-form" className="form-grid" onSubmit={onSubmit}>
        <Field label={tr("complaint")}>
          <textarea className="form-textarea" name="complaint" required maxLength={500} rows={2} autoFocus />
        </Field>
        <Field label={tr("findings")} optional locale={locale}>
          <textarea className="form-textarea" name="findings" maxLength={2000} rows={3} />
        </Field>
        <Field label={tr("diagnosis")} optional locale={locale}>
          <input className="form-input" name="diagnosis" maxLength={500} />
        </Field>
        <Field label={tr("treatment")} optional locale={locale}>
          <textarea className="form-textarea" name="treatment" maxLength={2000} rows={3} />
        </Field>
      </form>
    </Modal>
  );
}

function VaccineDialog({ patientId, onClose, onSaved }: { patientId: string; onClose: () => void; onSaved: () => void }) {
  const { tr, locale } = useWorkspace();
  const { pending, submit } = useSubmit(`/patients/${patientId}/vaccinations`, onSaved);
  const [givenAt, setGivenAt] = useState(toDateInput());
  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    void submit({
      vaccine: field(form, "vaccine"),
      givenAt: field(form, "givenAt"),
      nextDueAt: field(form, "nextDueAt") || null,
      batch: field(form, "batch"),
    });
  }
  return (
    <Modal open onClose={onClose} title={tr("addVaccination")} footer={<DialogFooter onClose={onClose} pending={pending} formId="vaccine-form" />}>
      <form id="vaccine-form" className="form-grid form-grid-2" onSubmit={onSubmit}>
        <div className="span-2">
          <Field label={tr("vaccine")}>
            <input className="form-input" name="vaccine" required maxLength={120} autoFocus />
          </Field>
        </div>
        <Field label={tr("givenAt")}>
          <input className="form-input" type="date" name="givenAt" required max={toDateInput()} value={givenAt} onChange={(event) => setGivenAt(event.target.value)} />
        </Field>
        <Field label={tr("nextDueAt")} optional locale={locale}>
          <input className="form-input" type="date" name="nextDueAt" min={givenAt} />
        </Field>
        <div className="span-2">
          <Field label={tr("batch")} optional locale={locale}>
            <input className="form-input" name="batch" maxLength={80} />
          </Field>
        </div>
      </form>
    </Modal>
  );
}

function StudyDialog({ patientId, onClose, onSaved }: { patientId: string; onClose: () => void; onSaved: () => void }) {
  const { tr, locale } = useWorkspace();
  const { pending, submit } = useSubmit(`/patients/${patientId}/studies`, onSaved);
  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    void submit({
      title: field(form, "title"),
      source: field(form, "source"),
      modality: field(form, "modality"),
      fileName: field(form, "fileName"),
    });
  }
  return (
    <Modal open onClose={onClose} title={tr("addStudy")} footer={<DialogFooter onClose={onClose} pending={pending} formId="study-form" />}>
      <form id="study-form" className="form-grid" onSubmit={onSubmit}>
        <Field label={tr("studyTitle")}>
          <input className="form-input" name="title" required maxLength={160} autoFocus placeholder="ЗАК, УЗД, рентген…" />
        </Field>
        <Field label={tr("source")}>
          <select className="form-select" name="source" defaultValue="manual">
            {DIAGNOSTIC_SOURCES.map((source) => (
              <option key={source} value={source}>
                {label(locale, "source", source)}
              </option>
            ))}
          </select>
        </Field>
        <Field label={tr("modality")} optional locale={locale}>
          <input className="form-input" name="modality" maxLength={80} />
        </Field>
        <Field label={tr("fileName")} optional locale={locale}>
          <input className="form-input" name="fileName" maxLength={200} />
        </Field>
      </form>
    </Modal>
  );
}
