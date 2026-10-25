-- AlterTable: the client's own ids at outside services that are only reserved so far (Meta ad
-- account, WhatsApp number, Drive folder, ... see ClientConnections in @enmo/shared). Public
-- identifiers, never tokens. Additive: existing clients get an empty object.
-- Rollback: ALTER TABLE "Client" DROP COLUMN "connections";
ALTER TABLE "Client" ADD COLUMN "connections" JSONB NOT NULL DEFAULT '{}';
