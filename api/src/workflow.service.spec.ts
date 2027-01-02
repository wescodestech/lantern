import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  NotFoundException,
} from "@nestjs/common";
import { Prisma, Role } from "@prisma/client";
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
    escalation: {
      create: jest.fn(),
      findUnique: jest.fn(),
      updateMany: jest.fn(),
    },
    auditEvent: { create: jest.fn() },
    $transaction: jest.fn(),
  };
  // Separate from the root client, so a write that leaves the transaction is caught.
  const tx = {
    request: { updateMany: jest.fn() },
    escalation: { create: jest.fn(), findUnique: jest.fn(), updateMany: jest.fn() },
    auditEvent: { create: jest.fn() },
  };
  const service = new WorkflowService(prisma as never);

  const charge = { displayName: "Avery Chen", role: Role.CHARGE_NURSE };
  const transport = { displayName: "Luis Ortega", role: Role.TRANSPORT_LEAD };
  const supervisor = { displayName: "Morgan Hale", role: Role.SUPERVISOR };

  // An urgent request created the given number of minutes ago.
  function stored(minutesAgo: number, extra: object = {}) {
    const createdAt = new Date(Date.now() - minutesAgo * 60_000);
    return {
      id: "req-1",
      status: "OPEN",
      createdAt,
      dueAt: new Date(createdAt.getTime() + 20 * 60_000),
      assignment: null,
      escalation: null,
      ...extra,
    };
  }

  beforeEach(() => {
    jest.resetAllMocks();
    prisma.$transaction.mockImplementation((run: (client: typeof tx) => unknown) => run(tx));
    tx.request.updateMany.mockResolvedValue({ count: 1 });
  });

  function expectAudit(actorName: string, action: string) {
    expect(tx.auditEvent.create).toHaveBeenCalledTimes(1);
    expect(tx.auditEvent.create).toHaveBeenCalledWith({
      data: { actorName, action, detail: "req-1" },
    });
    expect(prisma.auditEvent.create).not.toHaveBeenCalled();
  }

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

  it("sets dueAt from the same timestamp and ignores unknown fields", async () => {
    prisma.request.create.mockResolvedValue({ id: "req-1" });
    await service.createRequest(charge, {
      kind: "transport",
      patientRef: "LN-2002",
      origin: "ED",
      destination: "MRI",
      severity: "stat",
      status: "HANDED_OFF",
    } as never);
    const { data } = prisma.request.create.mock.calls[0][0];
    expect(data.dueAt.getTime() - data.createdAt.getTime()).toBe(10 * 60_000);
    expect(data).not.toHaveProperty("status");
  });

  it("rejects an invalid severity", async () => {
    await expect(
      service.createRequest(charge, {
        kind: "transport",
        patientRef: "LN-2003",
        origin: "ED",
        destination: "MRI",
        severity: "critical",
      }),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(prisma.request.create).not.toHaveBeenCalled();
  });

  it.each([
    ["charge nurse", charge],
    ["transport lead", transport],
  ])("blocks a %s before the deadline", async (_label, actor) => {
    prisma.request.findUnique.mockResolvedValue(stored(5));
    await expect(service.escalate(actor, "req-1", "Waiting")).rejects.toBeInstanceOf(
      ForbiddenException,
    );
    expect(tx.escalation.create).not.toHaveBeenCalled();
  });

  it("blocks a charge nurse on an assigned request, even a late one", async () => {
    prisma.request.findUnique.mockResolvedValue(
      stored(42, { status: "ASSIGNED", assignment: { createdAt: new Date() } }),
    );
    await expect(service.escalate(charge, "req-1", "Waiting")).rejects.toBeInstanceOf(
      ForbiddenException,
    );
  });

  it("lets a charge nurse escalate after the deadline and audits it", async () => {
    prisma.request.findUnique.mockResolvedValue(stored(42));
    await service.escalate(charge, "req-1", "  No unit yet  ");
    expect(tx.escalation.create).toHaveBeenCalledWith({
      data: {
        requestId: "req-1",
        trigger: "SLA_BREACH",
        reason: "No unit yet",
        raisedBy: "Avery Chen",
      },
    });
    expectAudit("Avery Chen", "request.escalate");
  });

  it.each(["OPEN", "ASSIGNED"])("lets a supervisor escalate an %s request early", async (status) => {
    const assignment = status === "ASSIGNED" ? { createdAt: new Date() } : null;
    prisma.request.findUnique.mockResolvedValue(stored(1, { status, assignment }));
    await service.escalate(supervisor, "req-1", "Family waiting");
    expect(tx.escalation.create.mock.calls[0][0].data.trigger).toBe("SUPERVISOR");
  });

  it("rejects escalating a handed-off request", async () => {
    prisma.request.findUnique.mockResolvedValue(stored(42, { status: "HANDED_OFF" }));
    await expect(service.escalate(supervisor, "req-1", "Late")).rejects.toBeInstanceOf(
      BadRequestException,
    );
  });

  it.each(["", "   ", "x".repeat(501)])("rejects a blank or oversized reason", async (reason) => {
    await expect(service.escalate(supervisor, "req-1", reason)).rejects.toBeInstanceOf(
      BadRequestException,
    );
    expect(tx.escalation.create).not.toHaveBeenCalled();
  });

  it("rejects a second escalation", async () => {
    prisma.request.findUnique.mockResolvedValue(stored(42, { escalation: { id: "esc-1" } }));
    await expect(service.escalate(charge, "req-1", "Again")).rejects.toBeInstanceOf(
      ConflictException,
    );
  });

  it("maps a concurrent escalation to a conflict", async () => {
    prisma.request.findUnique.mockResolvedValue(stored(42));
    tx.escalation.create.mockRejectedValue(
      new Prisma.PrismaClientKnownRequestError("duplicate", { code: "P2002", clientVersion: "6" }),
    );
    await expect(service.escalate(charge, "req-1", "Late")).rejects.toBeInstanceOf(
      ConflictException,
    );
    expect(tx.auditEvent.create).not.toHaveBeenCalled();
  });

  it.each([charge, transport])("only lets a supervisor acknowledge", async (actor) => {
    await expect(service.acknowledge(actor, "req-1", "Go")).rejects.toBeInstanceOf(
      ForbiddenException,
    );
  });

  it("rejects a blank directive", async () => {
    await expect(service.acknowledge(supervisor, "req-1", "  ")).rejects.toBeInstanceOf(
      BadRequestException,
    );
  });

  it("returns not found when there is no escalation", async () => {
    prisma.escalation.findUnique.mockResolvedValue(null);
    await expect(service.acknowledge(supervisor, "req-1", "Go")).rejects.toBeInstanceOf(
      NotFoundException,
    );
  });

  it("acknowledges an escalation and audits it", async () => {
    prisma.escalation.findUnique.mockResolvedValue({ acknowledgedAt: null });
    tx.escalation.updateMany.mockResolvedValue({ count: 1 });
    await service.acknowledge(supervisor, "req-1", " Send Transport 2 ");
    expect(tx.escalation.updateMany).toHaveBeenCalledWith({
      where: { requestId: "req-1", acknowledgedAt: null },
      data: {
        acknowledgedBy: "Morgan Hale",
        acknowledgedAt: expect.any(Date),
        directive: "Send Transport 2",
      },
    });
    expectAudit("Morgan Hale", "request.escalation_acknowledge");
  });

  it.each([
    ["already acknowledged", { acknowledgedAt: new Date() }],
    ["acknowledged concurrently", { acknowledgedAt: null }],
  ])("rejects a second acknowledgement (%s)", async (_label, escalation) => {
    prisma.escalation.findUnique.mockResolvedValue(escalation);
    tx.escalation.updateMany.mockResolvedValue({ count: 0 });
    await expect(service.acknowledge(supervisor, "req-1", "Go")).rejects.toBeInstanceOf(
      ConflictException,
    );
    expect(tx.auditEvent.create).not.toHaveBeenCalled();
  });

  it("conflicts without writing when the status changed before the transaction", async () => {
    prisma.request.findUnique.mockResolvedValue(stored(42));
    tx.request.updateMany.mockResolvedValue({ count: 0 });
    await expect(service.escalate(charge, "req-1", "Late")).rejects.toBeInstanceOf(
      ConflictException,
    );
    expect(tx.request.updateMany).toHaveBeenCalledWith({
      where: { id: "req-1", status: "OPEN" },
      data: { status: "OPEN" },
    });
    expect(tx.escalation.create).not.toHaveBeenCalled();
    expect(tx.auditEvent.create).not.toHaveBeenCalled();
  });

  it("locks the request row before creating the escalation", async () => {
    prisma.request.findUnique.mockResolvedValue(stored(42));
    await service.escalate(charge, "req-1", "Late");
    expect(tx.request.updateMany.mock.invocationCallOrder[0]).toBeLessThan(
      tx.escalation.create.mock.invocationCallOrder[0],
    );
  });

  it.each([
    ["overdue", stored(42)],
    ["missed", stored(42, { status: "ASSIGNED", assignment: { createdAt: new Date() } })],
  ])("records a supervisor escalation of an %s request as an SLA breach", async (_label, request) => {
    prisma.request.findUnique.mockResolvedValue(request);
    await service.escalate(supervisor, "req-1", "Late");
    expect(tx.escalation.create.mock.calls[0][0].data.trigger).toBe("SLA_BREACH");
  });

  it("lets a transport lead escalate an overdue open request", async () => {
    prisma.request.findUnique.mockResolvedValue(stored(42));
    await service.escalate(transport, "req-1", "No crew");
    expect(tx.escalation.create.mock.calls[0][0].data).toMatchObject({
      trigger: "SLA_BREACH",
      raisedBy: "Luis Ortega",
    });
    expectAudit("Luis Ortega", "request.escalate");
  });

  it("returns not found when escalating an unknown request", async () => {
    prisma.request.findUnique.mockResolvedValue(null);
    await expect(service.escalate(supervisor, "req-1", "Late")).rejects.toBeInstanceOf(
      NotFoundException,
    );
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it.each(
    ["kind", "patientRef", "origin", "destination"].flatMap((field) =>
      [undefined, "   ", 42, ["ED"]].map((value) => [field, value] as const),
    ),
  )("rejects a blank or non-string %s (%p)", async (field, value) => {
    const body = {
      kind: "transport",
      patientRef: "LN-2004",
      origin: "ED",
      destination: "MRI",
      severity: "urgent",
      [field]: value,
    };
    await expect(service.createRequest(charge, body as never)).rejects.toBeInstanceOf(
      BadRequestException,
    );
    expect(prisma.request.create).not.toHaveBeenCalled();
  });

  it("rejects a directive over 500 characters", async () => {
    await expect(
      service.acknowledge(supervisor, "req-1", "x".repeat(501)),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(tx.escalation.updateMany).not.toHaveBeenCalled();
  });

  it("accepts a directive of exactly 500 characters", async () => {
    prisma.escalation.findUnique.mockResolvedValue({ acknowledgedAt: null });
    tx.escalation.updateMany.mockResolvedValue({ count: 1 });
    await service.acknowledge(supervisor, "req-1", "x".repeat(500));
    expect(tx.escalation.updateMany.mock.calls[0][0].data.directive).toHaveLength(500);
  });

  it("lists requests with their SLA clock and escalation", async () => {
    const escalation = { id: "esc-1" };
    prisma.request.findMany.mockResolvedValue([stored(42, { escalation })]);
    const [listed] = await service.listRequests();
    expect(listed.escalation).toBe(escalation);
    expect(listed.sla.state).toBe("OVERDUE");
    expect(prisma.request.findMany.mock.calls[0][0].include.escalation).toBe(true);
  });
});
