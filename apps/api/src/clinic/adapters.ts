import { randomUUID } from "crypto";
import {
  DIAGNOSTIC_SOURCES,
  FISCAL_PROVIDERS,
  NOTIFY_CHANNELS,
  type DiagnosticSource,
  type FiscalProviderId,
  type NotifyChannel,
} from "@vetsync/shared";

export type AdapterKind = "fiscal" | "notify" | "diagnostic";

export type BuiltPayload = {
  provider: string;
  externalId: string;
  payload: string;
  status: string;
};

function pack(provider: string, body: unknown, status: string): BuiltPayload {
  return {
    provider,
    externalId: `${provider}_${randomUUID()}`,
    payload: JSON.stringify(body),
    status,
  };
}

/**
 * Local transport: payloads match the provider shape, but nothing leaves the server yet.
 * Statuses say so ("prepared"), so the UI never claims a receipt or message was delivered.
 */
export function buildFiscal(
  provider: FiscalProviderId,
  input: { invoiceId: string; totalKop: number },
): BuiltPayload {
  if (provider === "checkbox") {
    return pack(
      provider,
      { goods: [{ good: { name: "VetSync" }, quantity: 1000, price: input.totalKop }], payment: { type: "CASHLESS", value: input.totalKop } },
      "prepared",
    );
  }
  return pack(provider, { receipt: { id: input.invoiceId, sum: input.totalKop, tax: "no_vat" } }, "prepared");
}

export function buildNotification(
  channel: NotifyChannel,
  input: { destination: string; body: string },
): BuiltPayload {
  if (channel === "telegram") {
    return pack(channel, { chat_id: input.destination, text: input.body }, "prepared");
  }
  if (channel === "sms") {
    return pack(channel, { sender: "VetSync", recipients: [input.destination], text: input.body }, "prepared");
  }
  if (channel === "email") {
    return pack(channel, { to: input.destination, subject: "VetSync", text: input.body }, "prepared");
  }
  return pack(channel, { endpoint: input.destination, title: "VetSync", body: input.body }, "prepared");
}

export function buildStudy(
  source: DiagnosticSource,
  input: { title: string; fileName: string },
): BuiltPayload {
  if (source === "manual") {
    return pack(source, { fileName: input.fileName, title: input.title, storage: "local" }, "stored");
  }
  return pack(source, { device: "generic_analyzer", sample: input.title, fileName: input.fileName }, "stored");
}

export function listAdapters(): Array<{ kind: AdapterKind; id: string }> {
  return [
    ...FISCAL_PROVIDERS.map((id) => ({ kind: "fiscal" as const, id })),
    ...NOTIFY_CHANNELS.map((id) => ({ kind: "notify" as const, id })),
    ...DIAGNOSTIC_SOURCES.map((id) => ({ kind: "diagnostic" as const, id })),
  ];
}
