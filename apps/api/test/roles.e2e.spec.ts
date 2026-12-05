import type { INestApplication } from "@nestjs/common";
import { PERMISSIONS, STAFF_ROLES, can, type Permission } from "@vetsync/shared";
import { addStaff, at, createApp, plusMinutes, registerClinic, resetLimits, seedPatient, type Role, type Session } from "./helpers";

type Probe = {
  permission: Permission;
  name: string;
  run: (session: Session, ctx: Context) => Promise<{ status: number }>;
};

type Context = { clientId: string; patientId: string; itemId: string; invoiceId: string; paidInvoiceId: string; noteId: string; minute: number };

const probes: Probe[] = [
  { permission: "read", name: "list clients", run: (s) => s.get("/clients") },
  { permission: "read", name: "list staff", run: (s) => s.get("/staff") },
  { permission: "read", name: "list invoices", run: (s) => s.get("/invoices") },
  { permission: "read", name: "due vaccinations", run: (s) => s.get("/vaccinations/due") },
  { permission: "crmWrite", name: "create client", run: (s) => s.post("/clients", { name: "Role client" }) },
  { permission: "crmWrite", name: "update patient", run: (s, c) => s.patch(`/patients/${c.patientId}`, { weightKg: 4.2 }) },
  { permission: "archive", name: "archive client", run: async (s) => {
    const created = await sOwner.post("/clients", { name: "To archive" });
    return s.delete(`/clients/${created.body.id}`);
  } },
  { permission: "medicalWrite", name: "add record", run: (s, c) => s.post(`/patients/${c.patientId}/records`, { complaint: "Cough" }) },
  { permission: "medicalWrite", name: "add vaccination", run: (s, c) => s.post(`/patients/${c.patientId}/vaccinations`, { vaccine: "Rabies", givenAt: "2026-01-01" }) },
  { permission: "schedule", name: "book appointment", run: (s, c) => {
    c.minute += 1;
    const start = at(5, 8, c.minute);
    return s.post("/appointments", { patientId: c.patientId, start, end: plusMinutes(start, 1) });
  } },
  { permission: "inventoryManage", name: "create item", run: (s) => s.post("/inventory", { name: "Gloves", unit: "pcs" }) },
  { permission: "inventoryMove", name: "move stock", run: (s, c) => s.post(`/inventory/${c.itemId}/movements`, { delta: 1 }) },
  { permission: "invoiceCreate", name: "create invoice", run: (s, c) => s.post("/invoices", { clientId: c.clientId, lines: [{ description: "Visit", qty: 1, unitKop: 100 }] }) },
  { permission: "invoicePay", name: "pay invoice", run: async (s, c) => {
    const created = await sOwner.post("/invoices", { clientId: c.clientId, lines: [{ description: "Visit", qty: 1, unitKop: 100 }] });
    return s.post(`/invoices/${created.body.id}/pay`, { method: "cash" });
  } },
  { permission: "invoiceVoid", name: "void invoice", run: (s, c) => s.post(`/invoices/${c.invoiceId}/void`) },
  { permission: "fiscal", name: "fiscalize", run: async (s, c) => {
    const created = await sOwner.post("/invoices", { clientId: c.clientId, lines: [{ description: "Visit", qty: 1, unitKop: 100 }] });
    await sOwner.post(`/invoices/${created.body.id}/pay`, { method: "card" });
    return s.post(`/invoices/${created.body.id}/fiscal`, { provider: "checkbox" });
  } },
  { permission: "notify", name: "list notifications", run: (s) => s.get("/notifications") },
  { permission: "notify", name: "create notification", run: (s) => s.post("/notifications", { channel: "email", destination: "a@b.cd", body: "Hi" }) },
  { permission: "reports", name: "overview", run: (s) => s.get("/bi/overview") },
  { permission: "auditRead", name: "audit log", run: (s) => s.get("/audit") },
  { permission: "manageStaff", name: "add assistant", run: (s) => s.post("/staff", { name: "New", email: `x${Date.now()}${Math.random()}@ex.com`, password: "password1", role: "assistant" }) },
];

let sOwner: Session;

describe("role-based access", () => {
  let app: INestApplication;
  const sessions = {} as Record<Role, Session>;
  const ctx = {} as Context;

  beforeAll(async () => {
    app = await createApp();
    sOwner = await registerClinic(app, "Roles Clinic");
    sessions.owner = sOwner;
    for (const role of ["admin", "veterinarian", "assistant"] as const) {
      sessions[role] = await addStaff(sOwner, role);
    }
    Object.assign(ctx, await seedPatient(sOwner));
    ctx.itemId = (await sOwner.post("/inventory", { name: "Syringe", unit: "pcs" })).body.id;
    ctx.minute = 0;
  });

  afterAll(async () => {
    await app.close();
  });

  beforeEach(async () => {
    resetLimits(app);
    ctx.invoiceId = (await sOwner.post("/invoices", { clientId: ctx.clientId, lines: [{ description: "x", qty: 1, unitKop: 1 }] })).body.id;
  });

  it("covers every permission", () => {
    expect(new Set(probes.map((probe) => probe.permission))).toEqual(new Set(Object.keys(PERMISSIONS)));
  });

  for (const role of STAFF_ROLES) {
    for (const probe of probes) {
      const allowed = can(role, probe.permission);
      it(`${role} ${allowed ? "can" : "cannot"} ${probe.name}`, async () => {
        const response = await probe.run(sessions[role], ctx);
        if (allowed) {
          expect(response.status).toBeLessThan(300);
        } else {
          expect(response.status).toBe(403);
        }
      });
    }
  }

  it("lets admins manage only veterinarians and assistants", async () => {
    const admin = sessions.admin;
    const tryRole = (role: Role) =>
      admin.post("/staff", { name: role, email: `adm-${role}-${Date.now()}@ex.com`, password: "password1", role });
    expect((await tryRole("owner")).status).toBe(403);
    expect((await tryRole("admin")).status).toBe(403);
    expect((await tryRole("veterinarian")).status).toBe(201);
    expect((await admin.delete(`/staff/${sOwner.user.id}`)).status).toBe(403);
    const other = await addStaff(sOwner, "admin");
    expect((await admin.delete(`/staff/${other.user.id}`)).status).toBe(403);
    const vet = await addStaff(sOwner, "veterinarian");
    expect((await admin.delete(`/staff/${vet.user.id}`)).status).toBe(200);
  });

  it("protects the last owner and the caller's own account", async () => {
    expect((await sOwner.delete(`/staff/${sOwner.user.id}`)).status).toBe(400);
    const second = await addStaff(sOwner, "owner");
    expect((await second.delete(`/staff/${second.user.id}`)).body.message).toBe("cannot_remove_self");
    expect((await second.delete(`/staff/${sOwner.user.id}`)).status).toBe(200);
    expect((await second.delete("/staff/missing")).status).toBe(404);
    sOwner = second;
  });
});
