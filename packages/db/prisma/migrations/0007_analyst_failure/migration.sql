-- CreateTable: a weekly analysis that couldn't finish (the Analyst escalated, or its job ran out of
-- retries), kept per client and week so the Command Center's alerts list it until a run of that
-- week finishes.
CREATE TABLE "AnalystFailure" (
    "id" TEXT NOT NULL,
    "clientId" TEXT NOT NULL,
    "weekOf" DATE NOT NULL,
    "kind" TEXT NOT NULL,
    "reason" TEXT NOT NULL,
    "failedAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AnalystFailure_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "AnalystFailure_clientId_weekOf_key" ON "AnalystFailure"("clientId", "weekOf");

-- AddForeignKey
ALTER TABLE "AnalystFailure" ADD CONSTRAINT "AnalystFailure_clientId_fkey" FOREIGN KEY ("clientId") REFERENCES "Client"("id") ON DELETE CASCADE ON UPDATE CASCADE;
