import type { INestApplication } from "@nestjs/common";
import request from "supertest";
import { addStaff, at, clinicSlug, createApp, email, nextIp, plusMinutes, registerClinic, resetLimits, seedPatient, type Session } from "./helpers";

describe("clinic flows", () => {
  let app: INestApplication;
  let owner: Session;
  const http = () => request(app.getHttpServer());

  beforeAll(async () => {
    app = await createApp();
    owner = await registerClinic(app, "Ветклініка Флоу");
  });

  afterAll(async () => {
    await app.close();
  });

  beforeEach(() => resetLimits(app));

  describe("auth input", () => {
    it("validates registration and rejects duplicate emails", async () => {
      const ip = nextIp();
      const bad = await http().post("/auth/register").set("X-Forwarded-For", ip).send({ clinicName: "", name: "x", email: "bad", password: "1" });
      expect(bad.status).toBe(400);
      const dup = await http()
        .post("/auth/register")
        .set("X-Forwarded-For", ip)
        .send({ clinicName: "Dup", name: "x", email: owner.user.email.toUpperCase(), password: "password1" });
      expect(dup.status).toBe(409);
      expect((await http().post("/auth/register").set("X-Forwarded-For", ip).send({ clinicName: " ", name: "x", email: email("e"), password: "password1" })).status).toBe(400);
      expect(dup.body.message).toBe("email_taken");
      expect((await http().post("/auth/login").set("X-Forwarded-For", ip).send(["array"])).status).toBe(400);
      expect((await http().post("/auth/login").set("X-Forwarded-For", ip).send({ email: owner.user.email, password: "x" })).status).toBe(400);
    });

    it("transliterates the clinic slug and exposes it to staff", async () => {
      const slug = await clinicSlug(owner.user.tenantId);
      expect(slug).toMatch(/^vetklinika-flou-[0-9a-f]{6}$/);
      expect((await owner.get("/auth/clinic")).body).toEqual({ name: "Ветклініка Флоу", slug });
    });

    it("validates staff input and duplicate staff emails", async () => {
      expect((await owner.post("/staff", { name: "X", email: "bad", password: "password1", role: "assistant" })).status).toBe(400);
      expect((await owner.post("/staff", { name: "X", email: email("s"), password: "password1", role: "superuser" })).status).toBe(400);
      expect((await owner.post("/staff", { name: "X", email: owner.user.email, password: "password1", role: "assistant" })).status).toBe(409);
      const staff = await owner.get("/staff");
      expect(staff.body[0]).not.toHaveProperty("passwordHash");
    });
  });

  describe("CRM", () => {
    it("creates, searches, updates and archives clients and patients", async () => {
      const client = await owner.post("/clients", { name: "Олена Коваль", phone: "+38 (067) 555-44-33", email: "Olena@Example.com", note: "VIP" });
      expect(client.status).toBe(201);
      expect(client.body).toMatchObject({ phone: "+380675554433", email: "olena@example.com" });
      expect((await owner.post("/clients", { name: "X", phone: "12" })).status).toBe(400);
      expect((await owner.post("/clients", { name: "X", email: "nope" })).status).toBe(400);

      const patient = await owner.post("/patients", {
        clientId: client.body.id,
        name: "Мурка",
        species: "cat",
        breed: "British",
        sex: "female",
        color: "grey",
        microchip: "900000000000001",
        allergies: "penicillin",
        neutered: true,
        weightKg: 4.5,
        birthDate: "2020-03-01",
      });
      expect(patient.status).toBe(201);
      expect(patient.body).toMatchObject({ neutered: true, weightKg: 4.5, allergies: "penicillin" });
      expect((await owner.post("/patients", { clientId: client.body.id, name: "Bad", species: "cat", weightKg: -1 })).status).toBe(400);
      expect((await owner.post("/patients", { clientId: client.body.id, name: "Bad", species: "cat", neutered: "yes" })).status).toBe(400);
      expect((await owner.post("/patients", { clientId: client.body.id, name: "Bad", species: "cat", birthDate: "not-a-date" })).status).toBe(400);

      const byName = await owner.get("/clients?q=Олена");
      expect(byName.body.map((row: { id: string }) => row.id)).toContain(client.body.id);
      const byPhone = await owner.get("/clients?q=5554433");
      expect(byPhone.body[0].patients[0].name).toBe("Мурка");
      const pets = await owner.get(`/patients?q=мур&clientId=${client.body.id}&take=5`);
      expect(pets.body[0].client.name).toBe("Олена Коваль");
      expect((await owner.get("/patients?take=1000")).status).toBe(200);
      expect((await owner.get(`/clients/${client.body.id}`)).body.patients).toHaveLength(1);

      const renamed = await owner.patch(`/clients/${client.body.id}`, { name: "Олена К.", phone: "", email: "", note: "" });
      expect(renamed.body).toMatchObject({ name: "Олена К.", phone: "", email: "" });
      expect((await owner.patch(`/clients/${client.body.id}`, { name: "" })).status).toBe(400);
      const updated = await owner.patch(`/patients/${patient.body.id}`, { weightKg: 5, allergies: "", name: "Мурка II" });
      expect(updated.body).toMatchObject({ weightKg: 5, allergies: "", name: "Мурка II" });
      const ignored = await owner.patch(`/patients/${patient.body.id}`, { clientId: "other" });
      expect(ignored.body.client.id).toBe(client.body.id);

      expect((await owner.delete(`/clients/${client.body.id}`)).status).toBe(200);
      expect((await owner.get(`/clients/${client.body.id}`)).status).toBe(404);
      expect((await owner.get(`/patients/${patient.body.id}`)).status).toBe(404);
      expect((await owner.post("/patients", { clientId: client.body.id, name: "Late", species: "cat" })).status).toBe(404);
      expect((await owner.get("/clients?q=Олена К.")).body).toHaveLength(0);
      const archivedPet = await seedPatient(owner, "Archived");
      expect((await owner.delete(`/patients/${archivedPet.patientId}`)).status).toBe(200);
      expect((await owner.delete(`/patients/${archivedPet.patientId}`)).status).toBe(404);
      expect((await owner.post(`/patients/${archivedPet.patientId}/records`, { complaint: "x" })).status).toBe(404);
    });
  });

  describe("medical card", () => {
    it("stores records, vaccinations and studies and returns the full card", async () => {
      const vet = await addStaff(owner, "veterinarian");
      const { patientId } = await seedPatient(owner, "Рекс");
      expect((await vet.post(`/patients/${patientId}/records`, { complaint: "Кашель", diagnosis: "ГРВІ", treatment: "Спокій" })).status).toBe(201);
      expect((await vet.post(`/patients/${patientId}/records`, {})).status).toBe(400);
      const vaccine = await vet.post(`/patients/${patientId}/vaccinations`, { vaccine: "Rabies", givenAt: "2026-01-01", nextDueAt: "2026-01-05", batch: "B1" });
      expect(vaccine.status).toBe(201);
      expect((await vet.post(`/patients/${patientId}/vaccinations`, { vaccine: "Bad", givenAt: "2026-02-01", nextDueAt: "2026-01-01" })).status).toBe(400);
      const study = await vet.post(`/patients/${patientId}/studies`, { source: "generic_analyzer", title: "CBC", modality: "lab", fileName: "cbc.pdf" });
      expect(study.status).toBe(201);
      expect((await vet.post(`/patients/${patientId}/studies`, { source: "pacs", title: "X" })).body.message).toBe("unknown_adapter");
      expect((await vet.post(`/patients/${patientId}/studies`, { source: "manual", title: "Note" })).status).toBe(201);

      const card = await vet.get(`/patients/${patientId}`);
      expect(card.body.records).toHaveLength(1);
      expect(card.body.vaccines[0].vaccine).toBe("Rabies");
      expect(card.body.studies).toHaveLength(2);
      expect(card.body.client.name).toBe("Owner of Рекс");

      const due = await vet.get("/vaccinations/due");
      expect(due.body.find((row: { patient: { name: string } }) => row.patient.name === "Рекс")).toBeDefined();
    });
  });

  describe("schedule", () => {
    it("requires a time zone and blocks double booking for the patient and the doctor", async () => {
      const vet = await addStaff(owner, "veterinarian");
      const { patientId } = await seedPatient(owner, "Шарик");
      const other = await seedPatient(owner, "Тузик");
      const start = at(7, 9);
      expect((await owner.post("/appointments", { patientId, start: start.slice(0, 16), end: plusMinutes(start, 30).slice(0, 16) })).status).toBe(400);
      expect((await owner.post("/appointments", { patientId, start, end: start })).status).toBe(400);
      expect((await owner.post("/appointments", { patientId, start, end: plusMinutes(start, 13 * 60) })).status).toBe(400);
      expect((await owner.post("/appointments", { start, end: plusMinutes(start, 30) })).status).toBe(400);
      expect((await owner.post("/appointments", { patientId: "missing", start, end: plusMinutes(start, 30) })).status).toBe(404);
      expect((await owner.post("/appointments", { patientId, staffId: "missing", start, end: plusMinutes(start, 30) })).status).toBe(404);

      const first = await owner.post("/appointments", { patientId, staffId: vet.user.id, start, end: plusMinutes(start, 30), note: "Огляд" });
      expect(first.status).toBe(201);
      expect(first.body).toMatchObject({ status: "scheduled", staff: { id: vet.user.id } });
      expect(first.body.patient.client.name).toBe("Owner of Шарик");

      const samePatient = await owner.post("/appointments", { patientId, start: plusMinutes(start, 15), end: plusMinutes(start, 45) });
      expect(samePatient.status).toBe(409);
      expect(samePatient.body.message).toBe("slot_taken");
      const sameDoctor = await owner.post("/appointments", { patientId: other.patientId, staffId: vet.user.id, start: plusMinutes(start, 10), end: plusMinutes(start, 20) });
      expect(sameDoctor.status).toBe(409);
      const otherDoctor = await owner.post("/appointments", { patientId: other.patientId, start: plusMinutes(start, 10), end: plusMinutes(start, 20) });
      expect(otherDoctor.status).toBe(201);
      const adjacent = await owner.post("/appointments", { patientId, staffId: vet.user.id, start: plusMinutes(start, 30), end: plusMinutes(start, 60) });
      expect(adjacent.status).toBe(201);

      const parallel = await Promise.all(
        [0, 1, 2].map(() => owner.post("/appointments", { patientId, start: at(8, 9), end: plusMinutes(at(8, 9), 30) })),
      );
      expect(parallel.map((response) => response.status).sort()).toEqual([201, 409, 409]);

      expect((await owner.patch(`/appointments/${adjacent.body.id}`, { start: plusMinutes(start, 5), end: plusMinutes(start, 35) })).status).toBe(409);
      const moved = await owner.patch(`/appointments/${adjacent.body.id}`, { start: plusMinutes(start, 120), end: plusMinutes(start, 150), note: "Moved", staffId: "" });
      expect(moved.status).toBe(200);
      expect(moved.body.staff).toBeNull();
      expect((await owner.patch(`/appointments/${first.body.id}`, { status: "flying" })).status).toBe(400);
      expect((await owner.patch(`/appointments/${first.body.id}`, { status: "cancelled" })).body.status).toBe("cancelled");
      expect((await owner.post("/appointments", { patientId, start: plusMinutes(start, 15), end: plusMinutes(start, 45) })).status).toBe(201);
      expect((await owner.patch(`/appointments/${first.body.id}`, { status: "done" })).body.status).toBe("done");

      const range = await owner.get(`/appointments?from=${encodeURIComponent(at(7, 0))}&to=${encodeURIComponent(at(7, 23))}&staffId=${vet.user.id}`);
      expect(range.body.every((row: { staff: { id: string } | null }) => row.staff?.id === vet.user.id)).toBe(true);
      expect(range.body.length).toBeGreaterThan(0);
      expect((await owner.get("/appointments")).status).toBe(200);
    });
  });

  describe("inventory", () => {
    it("tracks stock and refuses to go negative", async () => {
      const item = await owner.post("/inventory", { name: "Шприц 5 мл", unit: "шт", threshold: 10 });
      expect(item.status).toBe(201);
      expect((await owner.post("/inventory", { name: "", unit: "x" })).status).toBe(400);
      expect((await owner.post(`/inventory/${item.body.id}/movements`, { delta: 25, note: "Поставка" })).body.quantity).toBe(25);
      expect((await owner.post(`/inventory/${item.body.id}/movements`, { delta: -30 })).body.message).toBe("insufficient_stock");
      expect((await owner.post(`/inventory/${item.body.id}/movements`, { delta: 0 })).status).toBe(400);
      expect((await owner.post(`/inventory/${item.body.id}/movements`, { delta: -20 })).body.quantity).toBe(5);
      expect((await owner.get("/inventory?q=шприц")).body[0].id).toBe(item.body.id);
      expect((await owner.get("/bi/overview")).body.lowStock).toBeGreaterThanOrEqual(1);
      expect((await owner.delete(`/inventory/${item.body.id}`)).status).toBe(200);
      expect((await owner.post(`/inventory/${item.body.id}/movements`, { delta: 1 })).status).toBe(404);
      expect((await owner.delete("/inventory/missing")).status).toBe(404);
    });
  });

  describe("invoices", () => {
    it("creates, pays, fiscalizes and voids clinic invoices", async () => {
      const { clientId } = await seedPatient(owner, "Бім");
      const invoice = await owner.post("/invoices", {
        clientId,
        lines: [
          { description: "Огляд", qty: 1, unitKop: 50000 },
          { description: "Вакцина", qty: 2, unitKop: 35000 },
        ],
      });
      expect(invoice.status).toBe(201);
      expect(invoice.body).toMatchObject({ status: "draft", totalKop: 120000, client: { id: clientId } });
      expect((await owner.post("/invoices", { clientId, lines: [] })).status).toBe(400);
      expect((await owner.post("/invoices", { clientId, lines: "many" })).status).toBe(400);
      expect((await owner.post("/invoices", { lines: [{ description: "x", qty: 0, unitKop: 1 }] })).status).toBe(400);
      expect((await owner.post("/invoices", { lines: [{ description: "x", qty: 10_000, unitKop: 100_000_000 }] })).status).toBe(400);
      expect((await owner.post("/invoices", { clientId: "missing", lines: [{ description: "x", qty: 1, unitKop: 1 }] })).status).toBe(404);
      const walkIn = await owner.post("/invoices", { lines: [{ description: "Корм", qty: 1, unitKop: 9900 }] });
      expect(walkIn.body.client).toBeNull();

      expect((await owner.post(`/invoices/${invoice.body.id}/fiscal`, { provider: "checkbox" })).body.message).toBe("invoice_state");
      expect((await owner.post(`/invoices/${invoice.body.id}/pay`, { method: "bitcoin" })).status).toBe(400);
      const paid = await owner.post(`/invoices/${invoice.body.id}/pay`, { method: "cash" });
      expect(paid.body).toMatchObject({ status: "paid", payments: [{ method: "cash", amountKop: 120000 }] });
      expect(paid.body.paidAt).toBeTruthy();
      expect((await owner.post(`/invoices/${invoice.body.id}/pay`, { method: "cash" })).body.message).toBe("invoice_state");
      expect((await owner.post(`/invoices/${invoice.body.id}/void`)).body.message).toBe("invoice_state");
      expect((await owner.post(`/invoices/${invoice.body.id}/fiscal`, { provider: "unknown" })).body.message).toBe("unknown_adapter");
      const receipt = await owner.post(`/invoices/${invoice.body.id}/fiscal`, { provider: "prro_ua" });
      expect(receipt.body).toMatchObject({ provider: "prro_ua", status: "prepared" });
      expect((await owner.post(`/invoices/${invoice.body.id}/fiscal`, { provider: "checkbox" })).body.message).toBe("already_fiscalized");
      expect((await owner.post("/invoices/missing/fiscal", { provider: "checkbox" })).status).toBe(404);
      expect((await owner.post("/invoices/missing/pay", { method: "card" })).status).toBe(404);

      expect((await owner.post(`/invoices/${walkIn.body.id}/void`)).body.status).toBe("void");
      expect((await owner.get("/invoices?status=paid")).body.every((row: { status: string }) => row.status === "paid")).toBe(true);
      expect((await owner.get(`/invoices?clientId=${clientId}`)).body).toHaveLength(1);
      expect((await owner.get("/invoices?status=weird")).status).toBe(200);
      const overview = await owner.get(`/bi/overview?dayStart=${encodeURIComponent(at(0, 0))}&dayEnd=${encodeURIComponent(at(1, 0))}`);
      expect(overview.body.revenueKop).toBeGreaterThanOrEqual(120000);
      expect(Object.keys(overview.body).sort()).toEqual(
        ["clients", "dueVaccinations", "lowStock", "patients", "revenueKop", "scheduled", "todayVisits", "unpaidInvoices"].sort(),
      );
    });
  });

  describe("notifications, plugins and audit", () => {
    it("prepares notifications and records an audit trail", async () => {
      const note = await owner.post("/notifications", { channel: "telegram", destination: "@owner", body: "Нагадування" });
      expect(note.body.status).toBe("queued");
      expect((await owner.post("/notifications", { channel: "pigeon", destination: "x", body: "x" })).body.message).toBe("unknown_adapter");
      const sent = await owner.post(`/notifications/${note.body.id}/dispatch`);
      expect(sent.body.status).toBe("prepared");
      expect((await owner.post(`/notifications/${note.body.id}/dispatch`)).body.message).toBe("already_sent");
      expect((await owner.get("/notifications")).body.length).toBeGreaterThan(0);

      const plugins = await owner.get("/plugins");
      expect(new Set(plugins.body.map((row: { kind: string }) => row.kind))).toEqual(new Set(["diagnostic", "fiscal", "notify"]));

      const audit = await owner.get("/audit");
      const actions = audit.body.map((row: { action: string }) => row.action);
      expect(actions).toEqual(expect.arrayContaining(["client.create", "invoice.pay", "invoice.void", "staff.create", "notification.dispatch"]));
      expect(audit.body.every((row: { actorId: string }) => typeof row.actorId === "string")).toBe(true);
    });
  });

  describe("public booking", () => {
    it("books without leaking ids, reuses the client and rejects bad input", async () => {
      const slug = await clinicSlug(owner.user.tenantId);
      const book = (body: object) => http().post(`/public/clinics/${slug}/appointments`).set("X-Forwarded-For", nextIp()).send(body);
      const base = { ownerName: "Андрій", phone: "+380 50 000 11 22", petName: "Лорд", species: "dog" };

      expect((await http().get("/public/clinics/nope-000000").set("X-Forwarded-For", nextIp())).status).toBe(404);
      expect((await book({ ...base, start: at(10, 9) })).status).toBe(201);
      const first = await book({ ...base, start: at(10, 11), note: "Кульгає" });
      expect(Object.keys(first.body).sort()).toEqual(["appointmentId", "end", "start"]);
      expect(new Date(first.body.end).getTime() - new Date(first.body.start).getTime()).toBe(30 * 60_000);
      expect((await book({ ...base, petName: "лорд", start: at(10, 11, 15) })).status).toBe(409);
      expect((await book({ ...base, phone: "" , start: at(11, 9) })).status).toBe(400);
      expect((await book({ ...base, start: at(11, 9).slice(0, 16) })).status).toBe(400);
      expect((await book({ ...base, start: at(-1, 9) })).status).toBe(400);
      expect((await book({ ...base, start: at(400, 9) })).status).toBe(400);
      expect((await http().post("/public/clinics/nope-000000/appointments").set("X-Forwarded-For", nextIp()).send({ ...base, start: at(12, 9) })).status).toBe(404);

      const clients = await owner.get("/clients?q=500001122");
      expect(clients.body).toHaveLength(1);
      expect(clients.body[0].patients).toHaveLength(1);
    });
  });
});
