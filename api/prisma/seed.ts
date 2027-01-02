import { PrismaClient, Role } from "@prisma/client";
import * as bcrypt from "bcryptjs";
import { dueAtFor } from "../src/sla";

const prisma = new PrismaClient();

async function main() {
  const passwordHash = await bcrypt.hash("lantern", 10);
  const users = [
    { username: "charge", displayName: "Avery Chen", role: Role.CHARGE_NURSE },
    { username: "transport", displayName: "Luis Ortega", role: Role.TRANSPORT_LEAD },
    { username: "supervisor", displayName: "Morgan Hale", role: Role.SUPERVISOR },
  ];

  for (const user of users) {
    await prisma.user.upsert({
      where: { username: user.username },
      update: { displayName: user.displayName, role: user.role, passwordHash },
      create: { ...user, passwordHash },
    });
  }

  const units = [
    { name: "Transport 1", kind: "vehicle", status: "available" },
    { name: "Transport 2", kind: "vehicle", status: "available" },
    { name: "Bed 4 West", kind: "bed", status: "available" },
  ];

  for (const unit of units) {
    await prisma.unit.upsert({
      where: { name: unit.name },
      update: unit,
      create: unit,
    });
  }

  const existing = await prisma.request.count();
  if (existing === 0) {
    const createdAt = new Date();
    await prisma.request.create({
      data: {
        kind: "transport",
        patientRef: "LN-1042",
        origin: "ED Bay 3",
        destination: "CT",
        severity: "urgent",
        createdAt,
        dueAt: dueAtFor("urgent", createdAt),
      },
    });
  }

  // Overdue demo request. Checked by patientRef so existing volumes get it once.
  const overdue = await prisma.request.findFirst({ where: { patientRef: "LN-1038" } });
  if (!overdue) {
    const createdAt = new Date(Date.now() - 42 * 60_000);
    await prisma.request.create({
      data: {
        kind: "transport",
        patientRef: "LN-1038",
        origin: "4 West",
        destination: "MRI",
        severity: "urgent",
        createdAt,
        dueAt: dueAtFor("urgent", createdAt),
      },
    });
  }
}

main()
  .catch((error) => {
    console.error(error);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
