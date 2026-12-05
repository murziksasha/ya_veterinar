"use client";

import { NOTIFY_CHANNELS, type NotificationDto } from "@vetsync/shared";
import { useState, type FormEvent } from "react";
import { Badge, Field, Modal, PageHeader, StateView } from "@/components/ui";
import { errorText, label } from "@/i18n/messages";
import { api } from "@/lib/client-api";
import { formatDateTime } from "@/lib/format";
import { useResource } from "@/lib/hooks";
import { useAction, useWorkspace } from "@/app/[locale]/app/workspace";

export function NotificationsScreen() {
  const { tr, locale } = useWorkspace();
  const run = useAction();
  const notes = useResource<NotificationDto[]>("/notifications");
  const [creating, setCreating] = useState(false);
  const [pending, setPending] = useState(false);

  async function dispatch(note: NotificationDto) {
    if (await run(() => api(`/notifications/${note.id}/dispatch`, { method: "POST" }), "saved")) {
      notes.reload();
    }
  }

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setPending(true);
    const ok = await run(
      () =>
        api("/notifications", {
          method: "POST",
          body: { channel: form.get("channel"), destination: String(form.get("destination")).trim(), body: String(form.get("body")).trim() },
        }),
      "saved",
    );
    setPending(false);
    if (ok) {
      setCreating(false);
      notes.reload();
    }
  }

  return (
    <div className="screen">
      <PageHeader
        title={tr("navNotifications")}
        actions={
          <button type="button" className="btn btn-primary" onClick={() => setCreating(true)}>
            + {tr("newNotification")}
          </button>
        }
      />
      <div className="alert alert-info">{tr("deliveryNotice")}</div>
      <section className="panel">
        <StateView
          locale={locale}
          loading={notes.loading && !notes.data}
          error={notes.error}
          errorText={errorText(locale, notes.error)}
          onRetry={notes.reload}
          empty={notes.data?.length === 0}
        >
          <table className="table">
            <thead>
              <tr>
                <th>{tr("issued")}</th>
                <th>{tr("channel")}</th>
                <th>{tr("destination")}</th>
                <th className="hide-sm">{tr("messageBody")}</th>
                <th>{tr("status")}</th>
                <th className="col-actions">
                  <span className="sr-only">{tr("actions")}</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {notes.data?.map((note) => (
                <tr key={note.id}>
                  <td>{formatDateTime(locale, note.createdAt)}</td>
                  <td>{label(locale, "channel", note.channel)}</td>
                  <td>{note.destination}</td>
                  <td className="hide-sm clamp">{note.body}</td>
                  <td>
                    <Badge tone={note.status === "queued" ? "warning" : "info"}>{label(locale, "notification", note.status)}</Badge>
                  </td>
                  <td className="col-actions">
                    {note.status === "queued" ? (
                      <button type="button" className="btn btn-secondary btn-sm" onClick={() => dispatch(note)}>
                        {tr("dispatch")}
                      </button>
                    ) : null}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </StateView>
      </section>
      {creating ? (
        <Modal
          open
          onClose={() => setCreating(false)}
          title={tr("newNotification")}
          footer={
            <>
              <button type="button" className="btn btn-secondary" onClick={() => setCreating(false)}>
                {tr("cancel")}
              </button>
              <button type="submit" form="notification-form" className="btn btn-primary" disabled={pending}>
                {tr("create")}
              </button>
            </>
          }
        >
          <form id="notification-form" className="form-grid" onSubmit={onSubmit}>
            <Field label={tr("channel")}>
              <select className="form-select" name="channel" defaultValue="sms">
                {NOTIFY_CHANNELS.map((channel) => (
                  <option key={channel} value={channel}>
                    {label(locale, "channel", channel)}
                  </option>
                ))}
              </select>
            </Field>
            <Field label={tr("destination")}>
              <input className="form-input" name="destination" required maxLength={200} placeholder="+380…, @username, email" />
            </Field>
            <Field label={tr("messageBody")}>
              <textarea className="form-textarea" name="body" required maxLength={1000} rows={4} />
            </Field>
          </form>
        </Modal>
      ) : null}
    </div>
  );
}
