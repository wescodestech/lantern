-- Dispatch deadline: add nullable, backfill from severity, then require it.
ALTER TABLE "Request" ADD COLUMN "dueAt" TIMESTAMP(3);

UPDATE "Request" SET "dueAt" = "createdAt" + CASE "severity"
    WHEN 'stat' THEN INTERVAL '10 minutes'
    WHEN 'urgent' THEN INTERVAL '20 minutes'
    ELSE INTERVAL '45 minutes'
END;

ALTER TABLE "Request" ALTER COLUMN "dueAt" SET NOT NULL;

-- CreateEnum
CREATE TYPE "EscalationTrigger" AS ENUM ('SLA_BREACH', 'SUPERVISOR');

-- CreateTable
CREATE TABLE "Escalation" (
    "id" TEXT NOT NULL,
    "requestId" TEXT NOT NULL,
    "trigger" "EscalationTrigger" NOT NULL,
    "reason" TEXT NOT NULL,
    "raisedBy" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "acknowledgedBy" TEXT,
    "acknowledgedAt" TIMESTAMP(3),
    "directive" TEXT,

    CONSTRAINT "Escalation_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "Escalation_requestId_key" ON "Escalation"("requestId");

-- AddForeignKey
ALTER TABLE "Escalation" ADD CONSTRAINT "Escalation_requestId_fkey" FOREIGN KEY ("requestId") REFERENCES "Request"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
