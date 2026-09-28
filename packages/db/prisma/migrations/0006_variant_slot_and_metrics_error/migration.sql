-- AlterTable: the SlotScore a variant's score counts in (a re-score after a time-zone change moves
-- it instead of counting it twice), and why its metrics can't be read (an open alert until a
-- capture is stored). Variants scored before this carry no slot and are read as counted in the
-- slot their publish time falls in under the client's current time zone.
ALTER TABLE "PostVariant" ADD COLUMN     "slotDayOfWeek" INTEGER,
ADD COLUMN     "slotHourBucket" INTEGER,
ADD COLUMN     "metricsError" TEXT,
ADD COLUMN     "metricsErrorAt" TIMESTAMP(3);
