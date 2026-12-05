-- VetSync is free: no clinic subscriptions, tariffs, or trials.
-- Clinic invoices to pet owners stay; they are paid in cash, by card, or by transfer.
-- Also: server-side sessions, audit log, extra patient fields, archiving,
-- the admin role, and tenant isolation without an application-settable bypass.

-- The existing policies still honour app.bypass_rls, so the data cleanup below sees every
-- tenant even when the migration owner is not a superuser. The setting is local to this transaction.
SELECT set_config('app.bypass_rls', 'on', true);

-- 1. Remove SaaS subscription data.
DELETE FROM "Invoice" WHERE "kind" = 'subscription';

DROP FUNCTION IF EXISTS public_clinic_by_slug(text);

ALTER TABLE "Tenant" DROP COLUMN "plan",
DROP COLUMN "trialEndsAt";

ALTER TABLE "Invoice" DROP COLUMN "kind",
DROP COLUMN "plan",
ADD COLUMN "authorId" TEXT NOT NULL DEFAULT '',
ADD COLUMN "clientId" TEXT,
ADD COLUMN "paidAt" TIMESTAMP(3);

UPDATE "Invoice" i SET "paidAt" = p."createdAt"
FROM (SELECT "invoiceId", max("createdAt") AS "createdAt" FROM "Payment" GROUP BY "invoiceId") p
WHERE p."invoiceId" = i."id" AND i."status" = 'paid';

-- 2. Payments record how the owner paid instead of a simulated online provider.
CREATE TYPE "PaymentMethod" AS ENUM ('cash', 'card', 'transfer');

ALTER TABLE "Payment"
ADD COLUMN "amountKop" INTEGER,
ADD COLUMN "authorId" TEXT NOT NULL DEFAULT '',
ADD COLUMN "method" "PaymentMethod" NOT NULL DEFAULT 'card';

UPDATE "Payment" p SET "amountKop" = i."totalKop" FROM "Invoice" i WHERE i."id" = p."invoiceId";

ALTER TABLE "Payment" ALTER COLUMN "amountKop" SET NOT NULL,
ALTER COLUMN "authorId" DROP DEFAULT,
ALTER COLUMN "method" DROP DEFAULT,
DROP COLUMN "externalId",
DROP COLUMN "payload",
DROP COLUMN "provider",
DROP COLUMN "status";

DROP TYPE "ClinicPlan";
DROP TYPE "InvoiceKind";
DROP TYPE "PaymentProviderId";

-- 3. Roles. The new value is not used inside this migration.
ALTER TYPE "StaffRole" ADD VALUE IF NOT EXISTS 'admin';

-- 4. New columns.
ALTER TABLE "Client" ADD COLUMN "archivedAt" TIMESTAMP(3);

ALTER TABLE "Patient" ADD COLUMN "allergies" TEXT NOT NULL DEFAULT '',
ADD COLUMN "archivedAt" TIMESTAMP(3),
ADD COLUMN "color" TEXT NOT NULL DEFAULT '',
ADD COLUMN "microchip" TEXT NOT NULL DEFAULT '',
ADD COLUMN "neutered" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN "weightKg" DOUBLE PRECISION;

ALTER TABLE "InventoryItem" ADD COLUMN "archivedAt" TIMESTAMP(3);

-- Appointment.staffId pointed at users without a constraint; clear orphans first.
UPDATE "Appointment" a SET "staffId" = NULL
WHERE a."staffId" IS NOT NULL AND NOT EXISTS (SELECT 1 FROM "User" u WHERE u."id" = a."staffId");

-- 5. New tables.
CREATE TABLE "Session" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "revokedAt" TIMESTAMP(3),
    "ip" TEXT NOT NULL DEFAULT '',
    "userAgent" TEXT NOT NULL DEFAULT '',

    CONSTRAINT "Session_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "AuditLog" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "actorId" TEXT NOT NULL,
    "action" TEXT NOT NULL,
    "entity" TEXT NOT NULL,
    "entityId" TEXT NOT NULL,
    "at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AuditLog_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "Session_tenantId_idx" ON "Session"("tenantId");
CREATE INDEX "Session_userId_idx" ON "Session"("userId");
CREATE INDEX "AuditLog_tenantId_at_idx" ON "AuditLog"("tenantId", "at");
CREATE INDEX "Vaccination_tenantId_nextDueAt_idx" ON "Vaccination"("tenantId", "nextDueAt");
CREATE INDEX "Appointment_tenantId_staffId_start_idx" ON "Appointment"("tenantId", "staffId", "start");
CREATE INDEX "Appointment_patientId_idx" ON "Appointment"("patientId");
CREATE INDEX "Invoice_clientId_idx" ON "Invoice"("clientId");

ALTER TABLE "Session" ADD CONSTRAINT "Session_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "Appointment" ADD CONSTRAINT "Appointment_staffId_fkey" FOREIGN KEY ("staffId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "Invoice" ADD CONSTRAINT "Invoice_clientId_fkey" FOREIGN KEY ("clientId") REFERENCES "Client"("id") ON DELETE SET NULL ON UPDATE CASCADE;

GRANT SELECT, INSERT, UPDATE, DELETE ON "Session", "AuditLog" TO vetsync_app;
-- The audit log is append-only for the application.
REVOKE UPDATE, DELETE ON "AuditLog" FROM vetsync_app;

-- 6. Tenant isolation. Policies no longer honour app.bypass_rls: any session could set that
-- custom setting. Operators who need cross-tenant access use a role with BYPASSRLS.
DO $$
DECLARE
  tbl text;
BEGIN
  FOREACH tbl IN ARRAY ARRAY[
    'User','Client','Patient','MedicalRecord','Vaccination','Appointment','InventoryItem',
    'StockMovement','Invoice','InvoiceLine','Payment','FiscalReceipt',
    'NotificationMessage','DiagnosticStudy','Session','AuditLog'
  ]
  LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', tbl);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', tbl);
    EXECUTE format('DROP POLICY IF EXISTS %I ON %I', 'tenant_isolation_' || lower(tbl), tbl);
    EXECUTE format('DROP POLICY IF EXISTS %I ON %I', 'tenant_isolation_' || tbl, tbl);
    EXECUTE format(
      'CREATE POLICY %I ON %I USING ("tenantId" = current_setting(''app.tenant_id'', true)) WITH CHECK ("tenantId" = current_setting(''app.tenant_id'', true))',
      'tenant_isolation_' || lower(tbl), tbl
    );
  END LOOP;
END $$;

DROP POLICY IF EXISTS tenant_isolation_tenant ON "Tenant";
CREATE POLICY tenant_isolation_tenant ON "Tenant"
  USING ("id" = current_setting('app.tenant_id', true))
  WITH CHECK ("id" = current_setting('app.tenant_id', true));

-- 7. Public clinic lookup returns only what the booking page shows.
CREATE FUNCTION public_clinic_by_slug(lookup_slug text)
RETURNS TABLE (id text, name text, slug text)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT t.id, t.name, t.slug FROM "Tenant" t WHERE t.slug = lookup_slug
$$;

REVOKE ALL ON FUNCTION public_clinic_by_slug(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public_clinic_by_slug(text) TO vetsync_app;

-- 8. The application role password no longer lives in migrations. `npm run db:setup`
-- (or the compose `migrate` service) sets it from APP_DB_PASSWORD. Without the
-- privilege to change roles, keep the old password and print a notice.
DO $$
BEGIN
  ALTER ROLE vetsync_app PASSWORD NULL;
EXCEPTION WHEN insufficient_privilege THEN
  RAISE NOTICE 'Could not clear the vetsync_app password; set it with npm run db:setup';
END $$;
