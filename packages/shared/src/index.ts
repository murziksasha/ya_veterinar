export type TenantId = string;

export const LOCALES = ["uk", "en"] as const;

export type Locale = (typeof LOCALES)[number];

export function isLocale(value: string): value is Locale {
  return (LOCALES as readonly string[]).includes(value);
}

export const STAFF_ROLES = ["owner", "admin", "veterinarian", "assistant"] as const;

export type StaffRole = (typeof STAFF_ROLES)[number];

export function isStaffRole(value: string): value is StaffRole {
  return (STAFF_ROLES as readonly string[]).includes(value);
}

/**
 * Role-based permissions. The API enforces them on every endpoint, and the web app uses
 * the same table to hide actions a role cannot perform.
 */
export const PERMISSIONS = {
  /** Read clients, patients, schedule, medical history, stock, invoices. */
  read: ["owner", "admin", "veterinarian", "assistant"],
  /** Create and edit clients and patients. */
  crmWrite: ["owner", "admin", "veterinarian", "assistant"],
  /** Archive clients, patients, and stock items. */
  archive: ["owner", "admin"],
  /** Medical records, vaccinations, diagnostic studies. */
  medicalWrite: ["owner", "veterinarian"],
  /** Create and change appointments. */
  schedule: ["owner", "admin", "veterinarian", "assistant"],
  /** Create stock items. */
  inventoryManage: ["owner", "admin"],
  /** Stock receipts and write-offs. */
  inventoryMove: ["owner", "admin", "veterinarian", "assistant"],
  /** Create invoices for pet owners. */
  invoiceCreate: ["owner", "admin", "veterinarian", "assistant"],
  /** Record a payment for an invoice. */
  invoicePay: ["owner", "admin", "veterinarian", "assistant"],
  /** Void an unpaid invoice. */
  invoiceVoid: ["owner", "admin"],
  /** Fiscal receipt (PRRO). */
  fiscal: ["owner", "admin", "assistant"],
  /** Client notifications. */
  notify: ["owner", "admin", "assistant"],
  /** Clinic report with revenue. */
  reports: ["owner", "admin"],
  /** Add and remove staff accounts. */
  manageStaff: ["owner", "admin"],
  /** Read the audit log. */
  auditRead: ["owner", "admin"],
} as const satisfies Record<string, readonly StaffRole[]>;

export type Permission = keyof typeof PERMISSIONS;

export function can(role: StaffRole, permission: Permission): boolean {
  return (PERMISSIONS[permission] as readonly StaffRole[]).includes(role);
}

/** Roles a given role may create or remove. Owners manage everyone, admins manage clinical staff. */
export function manageableRoles(role: StaffRole): readonly StaffRole[] {
  if (role === "owner") {
    return STAFF_ROLES;
  }
  if (role === "admin") {
    return ["veterinarian", "assistant"];
  }
  return [];
}

/** Signed-in staff member. No password material. */
export type AuthUser = {
  id: string;
  tenantId: string;
  email: string;
  name: string;
  role: StaffRole;
};

export const SESSION_COOKIE = "vetsync_session";

export const APPOINTMENT_STATUSES = ["scheduled", "done", "cancelled"] as const;
export type AppointmentStatus = (typeof APPOINTMENT_STATUSES)[number];

export const INVOICE_STATUSES = ["draft", "paid", "void"] as const;
export type InvoiceStatus = (typeof INVOICE_STATUSES)[number];

/** How a pet owner paid a clinic invoice. Online acquiring is not connected yet. */
export const PAYMENT_METHODS = ["cash", "card", "transfer"] as const;
export type PaymentMethod = (typeof PAYMENT_METHODS)[number];

export const FISCAL_PROVIDERS = ["checkbox", "prro_ua"] as const;
export type FiscalProviderId = (typeof FISCAL_PROVIDERS)[number];

export const NOTIFY_CHANNELS = ["telegram", "sms", "email", "push"] as const;
export type NotifyChannel = (typeof NOTIFY_CHANNELS)[number];

export const DIAGNOSTIC_SOURCES = ["manual", "generic_analyzer"] as const;
export type DiagnosticSource = (typeof DIAGNOSTIC_SOURCES)[number];

export const SPECIES = ["dog", "cat", "bird", "rodent", "rabbit", "reptile", "other"] as const;

export const PATIENT_SEXES = ["male", "female", "unknown"] as const;

export function isOneOf<T extends string>(values: readonly T[], value: string): value is T {
  return (values as readonly string[]).includes(value);
}

/* API response shapes (dates are ISO strings in JSON). */

export type ClientDto = {
  id: string;
  name: string;
  phone: string;
  email: string;
  note: string;
  createdAt: string;
  patients?: PatientDto[];
};

export type PatientDto = {
  id: string;
  clientId: string;
  name: string;
  species: string;
  breed: string;
  sex: string;
  color: string;
  microchip: string;
  allergies: string;
  neutered: boolean;
  weightKg: number | null;
  birthDate: string | null;
  createdAt: string;
  client?: { id: string; name: string; phone: string };
};

export type MedicalRecordDto = {
  id: string;
  patientId: string;
  authorId: string;
  at: string;
  complaint: string;
  findings: string;
  diagnosis: string;
  treatment: string;
};

export type VaccinationDto = {
  id: string;
  patientId: string;
  vaccine: string;
  givenAt: string;
  nextDueAt: string | null;
  batch: string;
  patient?: { id: string; name: string; client: { id: string; name: string; phone: string } };
};

export type StudyDto = {
  id: string;
  patientId: string;
  source: DiagnosticSource;
  title: string;
  modality: string;
  fileName: string;
  status: string;
  createdAt: string;
};

export type AppointmentDto = {
  id: string;
  patientId: string;
  staffId: string | null;
  start: string;
  end: string;
  status: AppointmentStatus;
  note: string;
  source: string;
  patient?: { id: string; name: string; species: string; client: { id: string; name: string; phone: string } };
  staff?: { id: string; name: string } | null;
};

export type PatientDetailDto = PatientDto & {
  client: { id: string; name: string; phone: string; email: string };
  records: MedicalRecordDto[];
  vaccines: VaccinationDto[];
  studies: StudyDto[];
  visits: AppointmentDto[];
};

export type InventoryItemDto = {
  id: string;
  name: string;
  unit: string;
  quantity: number;
  threshold: number;
};

export type InvoiceLineDto = { id: string; description: string; qty: number; unitKop: number };

export type PaymentDto = { id: string; method: PaymentMethod; amountKop: number; createdAt: string };

export type FiscalReceiptDto = { id: string; provider: FiscalProviderId; status: string; createdAt: string };

export type InvoiceDto = {
  id: string;
  status: InvoiceStatus;
  totalKop: number;
  clientId: string | null;
  createdAt: string;
  paidAt: string | null;
  client?: { id: string; name: string } | null;
  lines: InvoiceLineDto[];
  payments: PaymentDto[];
  receipts: FiscalReceiptDto[];
};

export type NotificationDto = {
  id: string;
  channel: NotifyChannel;
  destination: string;
  body: string;
  status: string;
  createdAt: string;
};

export type OverviewDto = {
  clients: number;
  patients: number;
  lowStock: number;
  dueVaccinations: number;
  revenueKop: number;
  scheduled: number;
  todayVisits: number;
  unpaidInvoices: number;
};

export type PublicClinicDto = { name: string; slug: string };

export type PublicBookingResult = { appointmentId: string; start: string; end: string };

export type AuditEntryDto = {
  id: string;
  actorId: string;
  action: string;
  entity: string;
  entityId: string;
  at: string;
};

/** Machine-readable API error codes. The web app translates them. */
export const API_ERRORS = [
  "invalid_input",
  "invalid_credentials",
  "email_taken",
  "not_found",
  "forbidden",
  "too_many_requests",
  "slot_taken",
  "invoice_state",
  "already_fiscalized",
  "insufficient_stock",
  "already_sent",
  "last_owner",
  "cannot_remove_self",
  "unknown_adapter",
  "unsupported_media_type",
] as const;
export type ApiErrorCode = (typeof API_ERRORS)[number];
