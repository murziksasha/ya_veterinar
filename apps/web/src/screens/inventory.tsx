"use client";

import type { InventoryItemDto } from "@vetsync/shared";
import { useState, type FormEvent } from "react";
import { Badge, EntityPicker, Field, Modal, PageHeader, StateView, useConfirm } from "@/components/ui";
import { errorText } from "@/i18n/messages";
import { api, query } from "@/lib/client-api";
import { formatNumber } from "@/lib/format";
import { useDebounced, useResource } from "@/lib/hooks";
import { searchItems } from "@/lib/pickers";
import { useAction, useWorkspace } from "@/app/[locale]/app/workspace";

export function InventoryScreen() {
  const { tr, locale, can } = useWorkspace();
  const run = useAction();
  const confirm = useConfirm();
  const [search, setSearch] = useState("");
  const q = useDebounced(search, 300);
  const items = useResource<InventoryItemDto[]>(`/inventory${query({ q, take: 200 })}`);
  const [creating, setCreating] = useState(false);
  const [moving, setMoving] = useState<{ item: InventoryItemDto | null; direction: 1 | -1 } | undefined>();

  async function archive(item: InventoryItemDto) {
    const ok = await confirm({ title: tr("archiveItemTitle"), body: tr("archiveItemBody"), confirmLabel: tr("archive"), danger: true });
    if (ok && (await run(() => api(`/inventory/${item.id}`, { method: "DELETE" }), "archived"))) {
      items.reload();
    }
  }

  return (
    <div className="screen">
      <PageHeader
        title={tr("navInventory")}
        actions={
          <>
            {can("inventoryMove") ? (
              <button type="button" className="btn btn-secondary" onClick={() => setMoving({ item: null, direction: -1 })}>
                {tr("stockMovement")}
              </button>
            ) : null}
            {can("inventoryManage") ? (
              <button type="button" className="btn btn-primary" onClick={() => setCreating(true)}>
                + {tr("newItem")}
              </button>
            ) : null}
          </>
        }
      />
      <div className="toolbar">
        <input
          className="form-input search-input"
          type="search"
          aria-label={tr("search")}
          placeholder={tr("search")}
          value={search}
          onChange={(event) => setSearch(event.target.value)}
        />
      </div>
      <section className="panel">
        <StateView
          locale={locale}
          loading={items.loading && !items.data}
          error={items.error}
          errorText={errorText(locale, items.error)}
          onRetry={items.reload}
          empty={items.data?.length === 0}
          emptyText={q ? tr("noResults") : tr("emptyState")}
        >
          <table className="table">
            <thead>
              <tr>
                <th>{tr("item")}</th>
                <th className="num">{tr("quantity")}</th>
                <th className="num hide-sm">{tr("threshold")}</th>
                <th className="col-actions">
                  <span className="sr-only">{tr("actions")}</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {items.data?.map((item) => {
                const low = item.threshold > 0 && item.quantity <= item.threshold;
                return (
                  <tr key={item.id}>
                    <td>
                      <strong>{item.name}</strong> {low ? <Badge tone="warning">{tr("lowStock")}</Badge> : null}
                    </td>
                    <td className="num">
                      {formatNumber(locale, item.quantity)} {item.unit}
                    </td>
                    <td className="num hide-sm">
                      {formatNumber(locale, item.threshold)} {item.unit}
                    </td>
                    <td className="col-actions">
                      <div className="row-actions">
                        {can("inventoryMove") ? (
                          <>
                            <button type="button" className="btn btn-secondary btn-sm" onClick={() => setMoving({ item, direction: 1 })}>
                              + {tr("receive")}
                            </button>
                            <button type="button" className="btn btn-secondary btn-sm" onClick={() => setMoving({ item, direction: -1 })}>
                              − {tr("writeOff")}
                            </button>
                          </>
                        ) : null}
                        {can("archive") ? (
                          <button type="button" className="btn btn-ghost-danger btn-sm" onClick={() => archive(item)}>
                            {tr("archive")}
                          </button>
                        ) : null}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </StateView>
      </section>
      {creating ? (
        <ItemDialog
          onClose={() => setCreating(false)}
          onSaved={() => {
            setCreating(false);
            items.reload();
          }}
        />
      ) : null}
      {moving ? (
        <MovementDialog
          initial={moving.item}
          direction={moving.direction}
          onClose={() => setMoving(undefined)}
          onSaved={() => {
            setMoving(undefined);
            items.reload();
          }}
        />
      ) : null}
    </div>
  );
}

function ItemDialog({ onClose, onSaved }: { onClose: () => void; onSaved: () => void }) {
  const { tr } = useWorkspace();
  const run = useAction();
  const [pending, setPending] = useState(false);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setPending(true);
    const ok = await run(
      () =>
        api("/inventory", {
          method: "POST",
          body: { name: String(form.get("name")).trim(), unit: String(form.get("unit")).trim(), threshold: Number(form.get("threshold") || 0) },
        }),
      "saved",
    );
    setPending(false);
    if (ok) {
      onSaved();
    }
  }

  return (
    <Modal
      open
      onClose={onClose}
      title={tr("newItem")}
      footer={
        <>
          <button type="button" className="btn btn-secondary" onClick={onClose}>
            {tr("cancel")}
          </button>
          <button type="submit" form="item-form" className="btn btn-primary" disabled={pending}>
            {tr("save")}
          </button>
        </>
      }
    >
      <form id="item-form" className="form-grid form-grid-2" onSubmit={onSubmit}>
        <div className="span-2">
          <Field label={tr("item")}>
            <input className="form-input" name="name" required maxLength={120} autoFocus />
          </Field>
        </div>
        <Field label={tr("unit")}>
          <input className="form-input" name="unit" required maxLength={20} placeholder="шт, мл, уп" />
        </Field>
        <Field label={tr("threshold")}>
          <input className="form-input" name="threshold" type="number" min={0} step={1} defaultValue={0} />
        </Field>
      </form>
    </Modal>
  );
}

function MovementDialog({
  initial,
  direction: initialDirection,
  onClose,
  onSaved,
}: {
  initial: InventoryItemDto | null;
  direction: 1 | -1;
  onClose: () => void;
  onSaved: () => void;
}) {
  const { tr, locale } = useWorkspace();
  const run = useAction();
  const [item, setItem] = useState<InventoryItemDto | null>(initial);
  const [direction, setDirection] = useState<1 | -1>(initialDirection);
  const [pending, setPending] = useState(false);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!item) {
      return;
    }
    const form = new FormData(event.currentTarget);
    const amount = Number(form.get("amount"));
    setPending(true);
    const ok = await run(
      () => api(`/inventory/${item.id}/movements`, { method: "POST", body: { delta: direction * amount, note: String(form.get("note") ?? "").trim() } }),
      "saved",
    );
    setPending(false);
    if (ok) {
      onSaved();
    }
  }

  return (
    <Modal
      open
      onClose={onClose}
      title={tr("stockMovement")}
      footer={
        <>
          <button type="button" className="btn btn-secondary" onClick={onClose}>
            {tr("cancel")}
          </button>
          <button type="submit" form="movement-form" className="btn btn-primary" disabled={pending || !item}>
            {tr("save")}
          </button>
        </>
      }
    >
      <form id="movement-form" className="form-grid" onSubmit={onSubmit}>
        <EntityPicker<InventoryItemDto>
          locale={locale}
          label={tr("item")}
          value={item}
          onChange={setItem}
          search={searchItems}
          getLabel={(row) => row.name}
          getDetail={(row) => `${formatNumber(locale, row.quantity)} ${row.unit}`}
          placeholder={tr("selectItem")}
          required
        />
        <div className="segmented" role="group" aria-label={tr("stockMovement")}>
          <button type="button" className={direction === 1 ? "active" : undefined} aria-pressed={direction === 1} onClick={() => setDirection(1)}>
            + {tr("receive")}
          </button>
          <button type="button" className={direction === -1 ? "active" : undefined} aria-pressed={direction === -1} onClick={() => setDirection(-1)}>
            − {tr("writeOff")}
          </button>
        </div>
        <Field label={`${tr("amount")}${item ? `, ${item.unit}` : ""}`}>
          <input className="form-input" name="amount" type="number" min={1} step={1} required defaultValue={1} />
        </Field>
        <Field label={tr("note")} optional locale={locale}>
          <input className="form-input" name="note" maxLength={300} />
        </Field>
      </form>
    </Modal>
  );
}
