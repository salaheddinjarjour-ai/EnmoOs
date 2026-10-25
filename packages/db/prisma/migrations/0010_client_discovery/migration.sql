-- AlterTable: the client's discovery questionnaire, as the team imported it (ClientDiscovery in
-- @enmo/shared). Null until one is imported; existing clients keep null.
ALTER TABLE "Client" ADD COLUMN "discovery" JSONB;
