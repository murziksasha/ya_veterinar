"use client";

import {
  PATIENT_SEXES,
  SPECIES,
  type AppointmentDto,
  type AuthUser,
  type ClientDto,
  type PatientDto,
} from "@vetsync/shared";
import { useState, type FormEvent } from "react";
import { EntityPicker, Field, Modal } from "@/components/ui";
import { label } from "@/i18n/messages";
import { api } from "@/lib/client-api";
import { addDays, localToInstant, toDateInput, toTimeInput } from "@/lib/format";
import { searchClients, searchPatients } from "@/lib/pickers";
import { useAction, useWorkspace } from "@/app/[locale]/app/workspace";

function value(form: FormData, name: string): string {
  return String(form.get(name) ?? "").trim();
}

function FormFooter({ onClose, pending, submitLabel, formId }: { onClose: () => void; pending: boolean; submitLabel: string; formId: string }) {
  const { tr } = useWorkspace();
  return (
    <>
      <button type="button" className="btn btn-secondary" onClick={onClose}>
        {tr("cancel")}
      </button>
      <button type="submit" form={formId} className="btn btn-primary" disabled={pending} aria-busy={pending}>
        {submitLabel}
      </button>
    </>
  );
}

/* ---------- Client ---------- */

export function ClientDialog({
  open,
  onClose,
  onSaved,
  client,
}: {
  open: boolean;
  onClose: () => void;
  onSaved: (client: ClientDto) => void;
  client?: ClientDto;
}) {
  const { tr, locale } = useWorkspace();
  const run = useAction();
  const [pending, setPending] = useState(false);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const body = { name: value(form, "name"), phone: value(form, "phone"), email: value(form, "email"), note: value(form, "note") };
    setPending(true);
    let saved: ClientDto | undefined;
    const ok = await run(async () => {
      saved = client
        ? await api<ClientDto>(`/clients/${client.id}`, { method: "PATCH", body })
        : await api<ClientDto>("/clients", { method: "POST", body });
    }, "saved");
    setPending(false);
    if (ok && saved) {
      onSaved(saved);
    }
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={client ? tr("editClient") : tr("newClient")}
      footer={<FormFooter onClose={onClose} pending={pending} submitLabel={tr("save")} formId="client-form" />}
    >
      <form id="client-form" className="form-grid" onSubmit={onSubmit}>
        <Field label={tr("name")}>
          <input className="form-input" name="name" required maxLength={120} defaultValue={client?.name} autoFocus />
        </Field>
        <Field label={tr("phone")} optional locale={locale}>
          <input className="form-input" name="phone" type="tel" inputMode="tel" maxLength={40} defaultValue={client?.phone} placeholder="+380 67 123 45 67" />
        </Field>
        <Field label={tr("email")} optional locale={locale}>
          <input className="form-input" name="email" type="email" maxLength={200} defaultValue={client?.email} />
        </Field>
        <Field label={tr("note")} optional locale={locale}>
          <textarea className="form-textarea" name="note" maxLength={500} rows={2} defaultValue={client?.note} />
        </Field>
      </form>
    </Modal>
  );
}

/* ---------- Patient ---------- */

export function PatientDialog({
  open,
  onClose,
  onSaved,
  patient,
  initialClient,
}: {
  open: boolean;
  onClose: () => void;
  onSaved: (patient: PatientDto) => void;
  patient?: PatientDto;
  initialClient?: { id: string; name: string; phone?: string } | null;
}) {
  const { tr, locale } = useWorkspace();
  const run = useAction();
  const [pending, setPending] = useState(false);
  const [owner, setOwner] = useState<{ id: string; name: string; phone?: string } | null>(initialClient ?? patient?.client ?? null);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!owner) {
      return;
    }
    const form = new FormData(event.currentTarget);
    const weight = value(form, "weightKg").replace(",", ".");
    const body = {
      clientId: owner.id,
      name: value(form, "name"),
      species: value(form, "species"),
      breed: value(form, "breed"),
      sex: value(form, "sex"),
      color: value(form, "color"),
      microchip: value(form, "microchip"),
      allergies: value(form, "allergies"),
      neutered: form.get("neutered") === "on",
      weightKg: weight ? Number(weight) : null,
      birthDate: value(form, "birthDate") || null,
    };
    setPending(true);
    let saved: PatientDto | undefined;
    const ok = await run(async () => {
      saved = patient
        ? await api<PatientDto>(`/patients/${patient.id}`, { method: "PATCH", body })
        : await api<PatientDto>("/patients", { method: "POST", body });
    }, "saved");
    setPending(false);
    if (ok && saved) {
      onSaved(saved);
    }
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      wide
      title={patient ? tr("editPatient") : tr("newPatient")}
      footer={<FormFooter onClose={onClose} pending={pending || !owner} submitLabel={tr("save")} formId="patient-form" />}
    >
      <form id="patient-form" className="form-grid form-grid-2" onSubmit={onSubmit}>
        <div className="span-2">
          <EntityPicker<{ id: string; name: string; phone?: string }>
            locale={locale}
            label={tr("client")}
            value={owner}
            onChange={setOwner}
            search={searchClients}
            getLabel={(item) => item.name}
            getDetail={(item) => item.phone ?? ""}
            placeholder={tr("searchPlaceholder")}
            required
            disabled={Boolean(patient)}
          />
        </div>
        <Field label={tr("name")}>
          <input className="form-input" name="name" required maxLength={120} defaultValue={patient?.name} />
        </Field>
        <Field label={tr("species")}>
          <select className="form-select" name="species" required defaultValue={patient?.species ?? "dog"}>
            {SPECIES.map((species) => (
              <option key={species} value={species}>
                {label(locale, "species", species)}
              </option>
            ))}
            {patient && !(SPECIES as readonly string[]).includes(patient.species) ? <option value={patient.species}>{patient.species}</option> : null}
          </select>
        </Field>
        <Field label={tr("breed")} optional locale={locale}>
          <input className="form-input" name="breed" maxLength={80} defaultValue={patient?.breed} />
        </Field>
        <Field label={tr("sex")}>
          <select className="form-select" name="sex" defaultValue={patient?.sex || "unknown"}>
            {PATIENT_SEXES.map((sex) => (
              <option key={sex} value={sex}>
                {label(locale, "sex", sex)}
              </option>
            ))}
          </select>
        </Field>
        <Field label={tr("birthDate")} optional locale={locale}>
          <input className="form-input" name="birthDate" type="date" max={toDateInput()} defaultValue={patient?.birthDate?.slice(0, 10)} />
        </Field>
        <Field label={tr("weightKg")} optional locale={locale}>
          <input className="form-input" name="weightKg" inputMode="decimal" pattern="\d+([.,]\d{1,3})?" defaultValue={patient?.weightKg ?? ""} />
        </Field>
        <Field label={tr("color")} optional locale={locale}>
          <input className="form-input" name="color" maxLength={80} defaultValue={patient?.color} />
        </Field>
        <Field label={tr("microchip")} optional locale={locale}>
          <input className="form-input" name="microchip" maxLength={40} defaultValue={patient?.microchip} />
        </Field>
        <div className="span-2">
          <Field label={tr("allergies")} optional locale={locale}>
            <input className="form-input" name="allergies" maxLength={500} defaultValue={patient?.allergies} />
          </Field>
        </div>
        <label className="checkbox span-2">
          <input type="checkbox" name="neutered" defaultChecked={patient?.neutered} />
          {tr("neutered")}
        </label>
      </form>
    </Modal>
  );
}

/* ---------- Appointment ---------- */

const DURATIONS = [15, 30, 45, 60, 90, 120];

type PatientChoice = { id: string; name: string; species?: string; client?: { name: string } };

export function AppointmentDialog({
  open,
  onClose,
  onSaved,
  staff,
  appointment,
  initialPatient,
  initialDate,
}: {
  open: boolean;
  onClose: () => void;
  onSaved: () => void;
  staff: AuthUser[];
  appointment?: AppointmentDto;
  initialPatient?: PatientChoice | null;
  initialDate?: Date;
}) {
  const { tr, locale } = useWorkspace();
  const run = useAction();
  const [pending, setPending] = useState(false);
  const [patient, setPatient] = useState<PatientChoice | null>(appointment?.patient ?? initialPatient ?? null);
  const startDate = appointment ? new Date(appointment.start) : nextSlot(initialDate);
  const initialDuration = appointment
    ? Math.round((new Date(appointment.end).getTime() - new Date(appointment.start).getTime()) / 60000)
    : 30;

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!patient) {
      return;
    }
    const form = new FormData(event.currentTarget);
    const start = localToInstant(value(form, "date"), value(form, "time"));
    if (!start) {
      return;
    }
    const end = new Date(new Date(start).getTime() + Number(value(form, "duration")) * 60000).toISOString();
    const body = { patientId: patient.id, staffId: value(form, "staffId"), start, end, note: value(form, "note") };
    setPending(true);
    const ok = await run(
      () =>
        appointment
          ? api(`/appointments/${appointment.id}`, { method: "PATCH", body: { staffId: body.staffId, start, end, note: body.note } })
          : api("/appointments", { method: "POST", body }),
      "saved",
    );
    setPending(false);
    if (ok) {
      onSaved();
    }
  }

  const doctors = staff.filter((member) => member.role === "veterinarian" || member.role === "owner" || member.role === "admin");

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={appointment ? tr("reschedule") : tr("newAppointment")}
      footer={<FormFooter onClose={onClose} pending={pending || !patient} submitLabel={tr("save")} formId="appointment-form" />}
    >
      <form id="appointment-form" className="form-grid form-grid-2" onSubmit={onSubmit}>
        <div className="span-2">
          <EntityPicker<PatientChoice>
            locale={locale}
            label={tr("patient")}
            value={patient}
            onChange={setPatient}
            search={searchPatients}
            getLabel={(item) => item.name}
            getDetail={(item) => [item.species ? label(locale, "species", item.species) : "", item.client?.name ?? ""].filter(Boolean).join(" · ")}
            placeholder={tr("selectPatient")}
            required
            disabled={Boolean(appointment)}
          />
        </div>
        <Field label={tr("date")}>
          <input className="form-input" type="date" name="date" required defaultValue={toDateInput(startDate)} />
        </Field>
        <Field label={tr("time")}>
          <input className="form-input" type="time" name="time" required step={300} defaultValue={toTimeInput(startDate)} />
        </Field>
        <Field label={tr("duration")}>
          <select className="form-select" name="duration" defaultValue={String(DURATIONS.includes(initialDuration) ? initialDuration : 30)}>
            {DURATIONS.map((minutes) => (
              <option key={minutes} value={minutes}>
                {tr("minutes", { n: minutes })}
              </option>
            ))}
          </select>
        </Field>
        <Field label={tr("doctor")}>
          <select className="form-select" name="staffId" defaultValue={appointment?.staffId ?? ""}>
            <option value="">{tr("noDoctor")}</option>
            {doctors.map((member) => (
              <option key={member.id} value={member.id}>
                {member.name} · {label(locale, "role", member.role)}
              </option>
            ))}
          </select>
        </Field>
        <div className="span-2">
          <Field label={tr("note")} optional locale={locale}>
            <input className="form-input" name="note" maxLength={300} defaultValue={appointment?.note} />
          </Field>
        </div>
      </form>
    </Modal>
  );
}

/** The next quarter hour today, or 09:00 on another day. */
function nextSlot(day?: Date): Date {
  const now = new Date();
  if (day && toDateInput(day) !== toDateInput(now)) {
    const base = new Date(day);
    base.setHours(9, 0, 0, 0);
    return base;
  }
  const slot = new Date(now);
  slot.setMinutes(Math.ceil((slot.getMinutes() + 1) / 15) * 15, 0, 0);
  return slot.getHours() >= 20 ? (() => { const tomorrow = addDays(slot, 1); tomorrow.setHours(9, 0, 0, 0); return tomorrow; })() : slot;
}
