import { ForbiddenException } from "@nestjs/common";
import { Role } from "@prisma/client";
import { WorkflowService } from "./workflow.service";

describe("WorkflowService", () => {
  const prisma = {
    request: {
      create: jest.fn(),
      findUnique: jest.fn(),
      update: jest.fn(),
      findMany: jest.fn(),
    },
    unit: {
      findUnique: jest.fn(),
      update: jest.fn(),
      findMany: jest.fn(),
    },
    auditEvent: { create: jest.fn() },
  };
  const service = new WorkflowService(prisma as never);

  beforeEach(() => {
    jest.clearAllMocks();
  });

  it("lets a charge nurse create a request", async () => {
    prisma.request.create.mockResolvedValue({ id: "req-1" });
    await service.createRequest(
      { displayName: "Avery Chen", role: Role.CHARGE_NURSE },
      {
        kind: "transport",
        patientRef: "LN-2001",
        origin: "ED",
        destination: "MRI",
        severity: "urgent",
      },
    );
    expect(prisma.auditEvent.create).toHaveBeenCalled();
  });

  it("blocks a charge nurse from assigning a unit", async () => {
    await expect(
      service.assign(
        { displayName: "Avery Chen", role: Role.CHARGE_NURSE },
        "req-1",
        "unit-1",
      ),
    ).rejects.toBeInstanceOf(ForbiddenException);
  });
});
