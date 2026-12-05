"use client";

import { manageableRoles, type AuthUser, type StaffRole } from "@vetsync/shared";
import { useState, type FormEvent } from "react";
import { Badge, Field, Modal, PageHeader, StateView, useConfirm } from "@/components/ui";
import { errorText, label } from "@/i18n/messages";
import { api } from "@/lib/client-api";
import { useResource } from "@/lib/hooks";
import { useAction, useWorkspace } from "@/app/[locale]/app/workspace";
import { BookingLink } from "./dashboard";

export function StaffScreen() {
  const { tr, locale, user, can } = useWorkspace();
  const run = useAction();
  const confirm = useConfirm();
  const staff = useResource<AuthUser[]>("/staff");
  const [creating, setCreating] = useState(false);
  const [pending, setPending] = useState(false);
  const roles = manageableRoles(user.role);

  async function remove(member: AuthUser) {
    const ok = await confirm({ title: tr("removeStaffTitle"), body: `${member.name} · ${tr("removeStaffBody")}`, confirmLabel: tr("remove"), danger: true });
    if (ok && (await run(() => api(`/staff/${member.id}`, { method: "DELETE" }), "deleted"))) {
      staff.reload();
    }
  }

  async function signOutEverywhere() {
    if (await run(() => api("/auth/logout-all", { method: "POST" }))) {
      window.location.href = `/${locale}/login`;
    }
  }

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setPending(true);
    const ok = await run(
      () =>
        api("/staff", {
          method: "POST",
          body: {
            name: String(form.get("name")).trim(),
            email: String(form.get("email")).trim(),
            password: String(form.get("password")),
            role: form.get("role") as StaffRole,
          },
        }),
      "saved",
    );
    setPending(false);
    if (ok) {
      setCreating(false);
      staff.reload();
    }
  }

  return (
    <div className="screen">
      <PageHeader
        title={tr("staff")}
        subtitle={tr("rolesHelp")}
        actions={
          <>
            <button type="button" className="btn btn-secondary" onClick={signOutEverywhere}>
              {tr("signOutAll")}
            </button>
            {can("manageStaff") ? (
              <button type="button" className="btn btn-primary" onClick={() => setCreating(true)}>
                + {tr("addStaff")}
              </button>
            ) : null}
          </>
        }
      />
      <section className="panel">
        <StateView locale={locale} loading={staff.loading && !staff.data} error={staff.error} errorText={errorText(locale, staff.error)} onRetry={staff.reload}>
          <table className="table">
            <thead>
              <tr>
                <th>{tr("name")}</th>
                <th>{tr("email")}</th>
                <th>{tr("role")}</th>
                <th className="col-actions">
                  <span className="sr-only">{tr("actions")}</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {staff.data?.map((member) => (
                <tr key={member.id}>
                  <td>
                    <strong>{member.name}</strong>
                    {member.id === user.id ? <span className="muted"> ({tr("you")})</span> : null}
                  </td>
                  <td>{member.email}</td>
                  <td>
                    <Badge tone={member.role === "owner" ? "info" : "neutral"}>{label(locale, "role", member.role)}</Badge>
                  </td>
                  <td className="col-actions">
                    {can("manageStaff") && member.id !== user.id && roles.includes(member.role) ? (
                      <button type="button" className="btn btn-ghost-danger btn-sm" onClick={() => remove(member)}>
                        {tr("remove")}
                      </button>
                    ) : null}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </StateView>
      </section>
      <BookingLink />
      {creating ? (
        <Modal
          open
          onClose={() => setCreating(false)}
          title={tr("addStaff")}
          footer={
            <>
              <button type="button" className="btn btn-secondary" onClick={() => setCreating(false)}>
                {tr("cancel")}
              </button>
              <button type="submit" form="staff-form" className="btn btn-primary" disabled={pending}>
                {tr("create")}
              </button>
            </>
          }
        >
          <form id="staff-form" className="form-grid" onSubmit={onSubmit}>
            <Field label={tr("name")}>
              <input className="form-input" name="name" required maxLength={120} autoFocus />
            </Field>
            <Field label={tr("email")}>
              <input className="form-input" name="email" type="email" required maxLength={200} autoComplete="off" />
            </Field>
            <Field label={tr("password")} hint={tr("passwordHint")}>
              <input className="form-input" name="password" type="password" required minLength={8} maxLength={200} autoComplete="new-password" />
            </Field>
            <Field label={tr("role")}>
              <select className="form-select" name="role" defaultValue={roles.includes("veterinarian") ? "veterinarian" : roles[0]}>
                {roles.map((role) => (
                  <option key={role} value={role}>
                    {label(locale, "role", role)}
                  </option>
                ))}
              </select>
            </Field>
          </form>
        </Modal>
      ) : null}
    </div>
  );
}
