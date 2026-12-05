"use client";

import {
  FISCAL_PROVIDERS,
  INVOICE_STATUSES,
  PAYMENT_METHODS,
  type ClientDto,
  type InvoiceDto,
  type InvoiceStatus,
} from "@vetsync/shared";
import { useState, type FormEvent } from "react";
import { Badge, EntityPicker, Field, Modal, PageHeader, StateView, Tabs, useConfirm } from "@/components/ui";
import { errorText, label } from "@/i18n/messages";
import { api, query } from "@/lib/client-api";
import { formatDateTime, formatMoney, parseMoney, shortId } from "@/lib/format";
import { useResource } from "@/lib/hooks";
import { searchClients } from "@/lib/pickers";
import { useAction, useWorkspace } from "@/app/[locale]/app/workspace";

type Filter = "all" | InvoiceStatus;

const TONES: Record<InvoiceStatus, "warning" | "success" | "neutral"> = { draft: "warning", paid: "success", void: "neutral" };

export function InvoicesScreen() {
  const { tr, locale, can } = useWorkspace();
  const run = useAction();
  const confirm = useConfirm();
  const [filter, setFilter] = useState<Filter>("all");
  const invoices = useResource<InvoiceDto[]>(`/invoices${query({ status: filter === "all" ? undefined : filter })}`);
  const [creating, setCreating] = useState(false);
  const [paying, setPaying] = useState<InvoiceDto | undefined>();
  const [viewing, setViewing] = useState<InvoiceDto | undefined>();

  async function voidInvoice(invoice: InvoiceDto) {
    const ok = await confirm({ title: tr("voidInvoiceTitle"), body: tr("voidInvoiceBody"), confirmLabel: tr("voidInvoice"), danger: true });
    if (ok && (await run(() => api(`/invoices/${invoice.id}/void`, { method: "POST" }), "saved"))) {
      invoices.reload();
      setViewing(undefined);
    }
  }

  async function fiscalize(invoice: InvoiceDto, provider: string) {
    if (await run(() => api(`/invoices/${invoice.id}/fiscal`, { method: "POST", body: { provider } }), "fiscalPrepared")) {
      invoices.reload();
      setViewing(undefined);
    }
  }

  return (
    <div className="screen">
      <PageHeader
        title={tr("navInvoices")}
        actions={
          can("invoiceCreate") ? (
            <button type="button" className="btn btn-primary" onClick={() => setCreating(true)}>
              + {tr("newInvoice")}
            </button>
          ) : null
        }
      />
      <Tabs<Filter>
        label={tr("navInvoices")}
        value={filter}
        onChange={setFilter}
        tabs={[{ id: "all", label: tr("all") }, ...INVOICE_STATUSES.map((status) => ({ id: status, label: label(locale, "invoice", status) }))]}
      />
      <section className="panel">
        <StateView
          locale={locale}
          loading={invoices.loading && !invoices.data}
          error={invoices.error}
          errorText={errorText(locale, invoices.error)}
          onRetry={invoices.reload}
          empty={invoices.data?.length === 0}
        >
          <table className="table table-hover">
            <thead>
              <tr>
                <th>{tr("invoiceNumber")}</th>
                <th>{tr("issued")}</th>
                <th>{tr("client")}</th>
                <th className="num">{tr("total")}</th>
                <th>{tr("status")}</th>
                <th className="col-actions">
                  <span className="sr-only">{tr("actions")}</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {invoices.data?.map((invoice) => (
                <tr key={invoice.id} onClick={() => setViewing(invoice)}>
                  <td>
                    <code>{shortId(invoice.id)}</code>
                  </td>
                  <td>{formatDateTime(locale, invoice.createdAt)}</td>
                  <td>{invoice.client?.name ?? <span className="muted">{tr("walkIn")}</span>}</td>
                  <td className="num">
                    <strong>{formatMoney(locale, invoice.totalKop)}</strong>
                  </td>
                  <td>
                    <Badge tone={TONES[invoice.status]}>{label(locale, "invoice", invoice.status)}</Badge>
                  </td>
                  <td className="col-actions" onClick={(event) => event.stopPropagation()}>
                    <div className="row-actions">
                      {invoice.status === "draft" && can("invoicePay") ? (
                        <button type="button" className="btn btn-primary btn-sm" onClick={() => setPaying(invoice)}>
                          {tr("pay")}
                        </button>
                      ) : null}
                      <button type="button" className="btn btn-secondary btn-sm" onClick={() => setViewing(invoice)}>
                        {tr("details")}
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </StateView>
      </section>
      {creating ? (
        <InvoiceDialog
          onClose={() => setCreating(false)}
          onSaved={(invoice) => {
            setCreating(false);
            invoices.reload();
            if (can("invoicePay")) {
              setPaying(invoice);
            }
          }}
        />
      ) : null}
      {paying ? (
        <PayDialog
          invoice={paying}
          onClose={() => setPaying(undefined)}
          onSaved={() => {
            setPaying(undefined);
            invoices.reload();
          }}
        />
      ) : null}
      {viewing ? (
        <Modal
          open
          wide
          onClose={() => setViewing(undefined)}
          title={`${tr("invoice")} ${shortId(viewing.id)}`}
          footer={
            <div className="modal-footer-actions">
              <button type="button" className="btn btn-secondary" onClick={() => window.print()}>
                {tr("print")}
              </button>
              {viewing.status === "draft" && can("invoiceVoid") ? (
                <button type="button" className="btn btn-ghost-danger" onClick={() => voidInvoice(viewing)}>
                  {tr("voidInvoice")}
                </button>
              ) : null}
              {viewing.status === "paid" && viewing.receipts.length === 0 && can("fiscal")
                ? FISCAL_PROVIDERS.map((provider) => (
                    <button key={provider} type="button" className="btn btn-secondary" onClick={() => fiscalize(viewing, provider)}>
                      {tr("fiscalize")}: {label(locale, "fiscal", provider)}
                    </button>
                  ))
                : null}
              {viewing.status === "draft" && can("invoicePay") ? (
                <button
                  type="button"
                  className="btn btn-primary"
                  onClick={() => {
                    setPaying(viewing);
                    setViewing(undefined);
                  }}
                >
                  {tr("pay")}
                </button>
              ) : null}
            </div>
          }
        >
          <InvoiceView invoice={viewing} />
        </Modal>
      ) : null}
    </div>
  );
}

function InvoiceView({ invoice }: { invoice: InvoiceDto }) {
  const { tr, locale } = useWorkspace();
  return (
    <div className="invoice-view printable">
      <dl className="kv-grid">
        <div className="kv">
          <dt>{tr("client")}</dt>
          <dd>{invoice.client?.name ?? tr("walkIn")}</dd>
        </div>
        <div className="kv">
          <dt>{tr("issued")}</dt>
          <dd>{formatDateTime(locale, invoice.createdAt)}</dd>
        </div>
        <div className="kv">
          <dt>{tr("status")}</dt>
          <dd>
            <Badge tone={TONES[invoice.status]}>{label(locale, "invoice", invoice.status)}</Badge>
          </dd>
        </div>
        {invoice.paidAt ? (
          <div className="kv">
            <dt>{tr("paidAt")}</dt>
            <dd>
              {formatDateTime(locale, invoice.paidAt)} · {invoice.payments.map((payment) => label(locale, "method", payment.method)).join(", ")}
            </dd>
          </div>
        ) : null}
        {invoice.receipts.length ? (
          <div className="kv">
            <dt>{tr("receipt")}</dt>
            <dd>
              {invoice.receipts.map((receipt) => `${label(locale, "fiscal", receipt.provider)} · ${label(locale, "notification", receipt.status)}`).join(", ")}
            </dd>
          </div>
        ) : null}
      </dl>
      <table className="table">
        <thead>
          <tr>
            <th>{tr("description")}</th>
            <th className="num">{tr("qty")}</th>
            <th className="num">{tr("unitPrice")}</th>
            <th className="num">{tr("lineTotal")}</th>
          </tr>
        </thead>
        <tbody>
          {invoice.lines.map((line) => (
            <tr key={line.id}>
              <td>{line.description}</td>
              <td className="num">{line.qty}</td>
              <td className="num">{formatMoney(locale, line.unitKop)}</td>
              <td className="num">{formatMoney(locale, line.qty * line.unitKop)}</td>
            </tr>
          ))}
        </tbody>
        <tfoot>
          <tr>
            <th colSpan={3} className="num">
              {tr("total")}
            </th>
            <th className="num">{formatMoney(locale, invoice.totalKop)}</th>
          </tr>
        </tfoot>
      </table>
    </div>
  );
}

type Line = { key: number; description: string; qty: string; price: string };

function InvoiceDialog({ onClose, onSaved }: { onClose: () => void; onSaved: (invoice: InvoiceDto) => void }) {
  const { tr, locale } = useWorkspace();
  const run = useAction();
  const [client, setClient] = useState<ClientDto | null>(null);
  const [lines, setLines] = useState<Line[]>([{ key: 1, description: "", qty: "1", price: "" }]);
  const [pending, setPending] = useState(false);

  const parsed = lines.map((line) => ({ ...line, qtyN: Number(line.qty), kop: parseMoney(line.price) }));
  const valid = parsed.every((line) => line.description.trim() && Number.isInteger(line.qtyN) && line.qtyN > 0 && line.kop !== undefined);
  const total = parsed.reduce((sum, line) => sum + (line.kop ?? 0) * (Number.isInteger(line.qtyN) ? line.qtyN : 0), 0);

  function update(key: number, patch: Partial<Line>) {
    setLines((current) => current.map((line) => (line.key === key ? { ...line, ...patch } : line)));
  }

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!valid) {
      return;
    }
    setPending(true);
    let saved: InvoiceDto | undefined;
    const ok = await run(async () => {
      saved = await api<InvoiceDto>("/invoices", {
        method: "POST",
        body: {
          clientId: client?.id,
          lines: parsed.map((line) => ({ description: line.description.trim(), qty: line.qtyN, unitKop: line.kop })),
        },
      });
    }, "saved");
    setPending(false);
    if (ok && saved) {
      onSaved(saved);
    }
  }

  return (
    <Modal
      open
      wide
      onClose={onClose}
      title={tr("newInvoice")}
      footer={
        <>
          <span className="modal-total">
            {tr("total")}: <strong>{formatMoney(locale, total)}</strong>
          </span>
          <button type="button" className="btn btn-secondary" onClick={onClose}>
            {tr("cancel")}
          </button>
          <button type="submit" form="invoice-form" className="btn btn-primary" disabled={pending || !valid}>
            {tr("create")}
          </button>
        </>
      }
    >
      <form id="invoice-form" className="form-grid" onSubmit={onSubmit}>
        <EntityPicker<ClientDto>
          locale={locale}
          label={`${tr("client")} (${tr("optional")})`}
          value={client}
          onChange={setClient}
          search={searchClients}
          getLabel={(row) => row.name}
          getDetail={(row) => row.phone}
          placeholder={tr("searchPlaceholder")}
        />
        <fieldset className="lines">
          <legend>{tr("lines")}</legend>
          {lines.map((line, index) => (
            <div key={line.key} className="line-row">
              <Field label={tr("description")}>
                <input
                  className="form-input"
                  value={line.description}
                  maxLength={200}
                  required
                  autoFocus={index === 0}
                  onChange={(event) => update(line.key, { description: event.target.value })}
                />
              </Field>
              <Field label={tr("qty")}>
                <input
                  className="form-input"
                  type="number"
                  min={1}
                  step={1}
                  required
                  value={line.qty}
                  onChange={(event) => update(line.key, { qty: event.target.value })}
                />
              </Field>
              <Field label={tr("unitPrice")}>
                <input
                  className="form-input"
                  inputMode="decimal"
                  required
                  placeholder="0,00"
                  value={line.price}
                  aria-invalid={line.price !== "" && parseMoney(line.price) === undefined}
                  onChange={(event) => update(line.key, { price: event.target.value })}
                />
              </Field>
              <button
                type="button"
                className="icon-button"
                aria-label={tr("removeLine")}
                disabled={lines.length === 1}
                onClick={() => setLines((current) => current.filter((item) => item.key !== line.key))}
              >
                ×
              </button>
            </div>
          ))}
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={() => setLines((current) => [...current, { key: Date.now(), description: "", qty: "1", price: "" }])}
          >
            + {tr("addLine")}
          </button>
        </fieldset>
      </form>
    </Modal>
  );
}

function PayDialog({ invoice, onClose, onSaved }: { invoice: InvoiceDto; onClose: () => void; onSaved: () => void }) {
  const { tr, locale } = useWorkspace();
  const run = useAction();
  const [method, setMethod] = useState<(typeof PAYMENT_METHODS)[number]>("cash");
  const [pending, setPending] = useState(false);

  async function pay() {
    setPending(true);
    const ok = await run(() => api(`/invoices/${invoice.id}/pay`, { method: "POST", body: { method } }), "paid");
    setPending(false);
    if (ok) {
      onSaved();
    }
  }

  return (
    <Modal
      open
      onClose={onClose}
      title={`${tr("pay")} · ${formatMoney(locale, invoice.totalKop)}`}
      footer={
        <>
          <button type="button" className="btn btn-secondary" onClick={onClose}>
            {tr("cancel")}
          </button>
          <button type="button" className="btn btn-primary" disabled={pending} onClick={pay}>
            {tr("pay")}
          </button>
        </>
      }
    >
      <fieldset className="radio-group">
        <legend>{tr("paymentMethod")}</legend>
        {PAYMENT_METHODS.map((option) => (
          <label key={option} className="radio">
            <input type="radio" name="method" value={option} checked={method === option} onChange={() => setMethod(option)} />
            {label(locale, "method", option)}
          </label>
        ))}
      </fieldset>
    </Modal>
  );
}
