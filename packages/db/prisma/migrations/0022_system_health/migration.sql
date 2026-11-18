-- The health list (Fixer phase 0): what the server went through, what a person has set aside,
-- and an audit log the database itself keeps append-only. Adds only; no existing table changes
-- shape. A build from before this migration runs on the schema as it is after it, with one
-- difference: that build completed a client.update audit row after writing it (the count of
-- posts it took off the schedule), which the trigger now refuses. It logs the refusal and goes
-- on; drop the trigger if that build has to run for long.
--
-- Rollback:
--   DROP TRIGGER "AuditLog_append_only" ON "AuditLog";
--   DROP FUNCTION "enmo_audit_log_append_only"();
--   DROP TABLE "HealthAcknowledgement";
--   DROP TABLE "SystemEvent";

-- CreateTable
CREATE TABLE "SystemEvent" (
    "id" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "level" TEXT NOT NULL,
    "message" TEXT NOT NULL,
    "data" JSONB,
    "build" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SystemEvent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "HealthAcknowledgement" (
    "itemId" TEXT NOT NULL,
    "fingerprint" TEXT NOT NULL,
    "userId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "HealthAcknowledgement_pkey" PRIMARY KEY ("itemId")
);

-- CreateIndex
CREATE INDEX "SystemEvent_createdAt_idx" ON "SystemEvent"("createdAt");

-- CreateIndex
CREATE INDEX "SystemEvent_kind_createdAt_idx" ON "SystemEvent"("kind", "createdAt");

-- AddForeignKey
ALTER TABLE "HealthAcknowledgement" ADD CONSTRAINT "HealthAcknowledgement_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- The audit log is append-only at the database, not only by convention. No row is deleted, and
-- the one change allowed is the actor being cleared when their account is deleted (the foreign
-- key's ON DELETE SET NULL): the account must really be gone, and everything else about the row
-- must stay as it was written. TRUNCATE is not covered: it needs the table's owner, the app never
-- runs it, and the tests empty their database with it.
CREATE FUNCTION "enmo_audit_log_append_only"() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'UPDATE'
     AND NEW."actorId" IS NULL
     AND NOT EXISTS (SELECT 1 FROM "User" WHERE "id" = OLD."actorId")
     AND NEW."id" = OLD."id"
     AND NEW."action" = OLD."action"
     AND NEW."entityType" = OLD."entityType"
     AND NEW."entityId" IS NOT DISTINCT FROM OLD."entityId"
     AND NEW."data" IS NOT DISTINCT FROM OLD."data"
     AND NEW."ip" IS NOT DISTINCT FROM OLD."ip"
     AND NEW."createdAt" = OLD."createdAt"
  THEN
    RETURN NEW;
  END IF;
  RAISE EXCEPTION 'AuditLog is append-only: % refused', TG_OP;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER "AuditLog_append_only"
BEFORE UPDATE OR DELETE ON "AuditLog"
FOR EACH ROW EXECUTE FUNCTION "enmo_audit_log_append_only"();
