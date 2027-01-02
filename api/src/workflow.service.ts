import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { EscalationTrigger, Prisma, RequestStatus, Role } from "@prisma/client";
import { PrismaService } from "./prisma.service";
import { dueAtFor, isSeverity, slaFor } from "./sla";

const MAX_TEXT = 500;

export type Actor = {
  displayName: string;
  role: Role;
};

@Injectable()
export class WorkflowService {
  constructor(private readonly prisma: PrismaService) {}

  async listRequests() {
    const requests = await this.prisma.request.findMany({
      include: { assignment: true, handoffs: true, escalation: true },
      orderBy: { createdAt: "desc" },
    });
    const now = new Date();
    return requests.map((request) => ({ ...request, sla: slaFor(request, now) }));
  }

  listUnits() {
    return this.prisma.unit.findMany({ orderBy: { name: "asc" } });
  }

  async createRequest(
    actor: Actor,
    body: {
      kind: string;
      patientRef: string;
      origin: string;
      destination: string;
      severity: string;
    },
  ) {
    this.requireRole(actor, [Role.CHARGE_NURSE, Role.SUPERVISOR]);
    const severity = body?.severity;
    if (!isSeverity(severity)) {
      throw new BadRequestException("Severity must be stat, urgent, or routine");
    }
    const createdAt = new Date();
    const request = await this.prisma.request.create({
      data: {
        kind: this.requiredText(body.kind, "Kind"),
        patientRef: this.requiredText(body.patientRef, "Patient"),
        origin: this.requiredText(body.origin, "Origin"),
        destination: this.requiredText(body.destination, "Destination"),
        severity,
        createdAt,
        dueAt: dueAtFor(severity, createdAt),
      },
    });
    await this.audit(actor.displayName, "request.create", request.id);
    return request;
  }

  async assign(actor: Actor, requestId: string, unitId: string) {
    this.requireRole(actor, [Role.TRANSPORT_LEAD, Role.SUPERVISOR]);
    const request = await this.getRequest(requestId);
    if (request.status !== RequestStatus.OPEN) {
      throw new BadRequestException("Only open requests can be assigned");
    }
    const unit = await this.prisma.unit.findUnique({ where: { id: unitId } });
    if (!unit) {
      throw new NotFoundException("Unit not found");
    }
    const updated = await this.prisma.request.update({
      where: { id: requestId },
      data: {
        status: RequestStatus.ASSIGNED,
        assignment: {
          create: { unitId, leadName: actor.displayName },
        },
      },
      include: { assignment: true, handoffs: true },
    });
    await this.prisma.unit.update({
      where: { id: unitId },
      data: { status: "assigned" },
    });
    await this.audit(actor.displayName, "request.assign", `${requestId}:${unit.name}`);
    return updated;
  }

  async handoff(actor: Actor, requestId: string, note: string) {
    this.requireRole(actor, [Role.TRANSPORT_LEAD, Role.SUPERVISOR]);
    const request = await this.getRequest(requestId);
    if (request.status !== RequestStatus.ASSIGNED) {
      throw new BadRequestException("Only assigned requests can be handed off");
    }
    if (!note.trim()) {
      throw new BadRequestException("Handoff note is required");
    }
    const updated = await this.prisma.request.update({
      where: { id: requestId },
      data: {
        status: RequestStatus.HANDED_OFF,
        handoffs: {
          create: { note: note.trim(), actorName: actor.displayName },
        },
      },
      include: { assignment: true, handoffs: true },
    });
    await this.audit(actor.displayName, "request.handoff", requestId);
    return updated;
  }

  async escalate(actor: Actor, requestId: string, reason: string) {
    const text = this.requiredText(reason, "Reason", MAX_TEXT);
    const request = await this.prisma.request.findUnique({
      where: { id: requestId },
      include: { assignment: true, escalation: true },
    });
    if (!request) {
      throw new NotFoundException("Request not found");
    }
    if (request.status === RequestStatus.HANDED_OFF) {
      throw new BadRequestException("Handed-off requests cannot be escalated");
    }
    if (request.escalation) {
      throw new ConflictException("Request is already escalated");
    }
    const { state } = slaFor(request, new Date());
    const overdueAndOpen = request.status === RequestStatus.OPEN && state === "OVERDUE";
    if (actor.role !== Role.SUPERVISOR && !overdueAndOpen) {
      throw new ForbiddenException(
        "Only a supervisor can escalate before an open request is overdue",
      );
    }
    const trigger =
      state === "OVERDUE" || state === "MISSED"
        ? EscalationTrigger.SLA_BREACH
        : EscalationTrigger.SUPERVISOR;

    try {
      return await this.prisma.$transaction(async (tx) => {
        // Locks the row and fails if a handoff or assignment changed the status since the read.
        const { count } = await tx.request.updateMany({
          where: { id: requestId, status: request.status },
          data: { status: request.status },
        });
        if (count === 0) {
          throw new ConflictException("Request changed, try again");
        }
        const escalation = await tx.escalation.create({
          data: { requestId, trigger, reason: text, raisedBy: actor.displayName },
        });
        await this.audit(actor.displayName, "request.escalate", requestId, tx);
        return escalation;
      });
    } catch (error) {
      // A concurrent escalation won the unique requestId.
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
        throw new ConflictException("Request is already escalated");
      }
      throw error;
    }
  }

  async acknowledge(actor: Actor, requestId: string, directive: string) {
    this.requireRole(actor, [Role.SUPERVISOR]);
    const text = this.requiredText(directive, "Directive", MAX_TEXT);
    const escalation = await this.prisma.escalation.findUnique({ where: { requestId } });
    if (!escalation) {
      throw new NotFoundException("Escalation not found");
    }
    if (escalation.acknowledgedAt) {
      throw new ConflictException("Escalation is already acknowledged");
    }
    return this.prisma.$transaction(async (tx) => {
      const { count } = await tx.escalation.updateMany({
        where: { requestId, acknowledgedAt: null },
        data: {
          acknowledgedBy: actor.displayName,
          acknowledgedAt: new Date(),
          directive: text,
        },
      });
      if (count === 0) {
        throw new ConflictException("Escalation is already acknowledged");
      }
      await this.audit(actor.displayName, "request.escalation_acknowledge", requestId, tx);
      return tx.escalation.findUnique({ where: { requestId } });
    });
  }

  private requiredText(value: unknown, field: string, max?: number) {
    const text = typeof value === "string" ? value.trim() : "";
    if (!text) {
      throw new BadRequestException(`${field} is required`);
    }
    if (max && text.length > max) {
      throw new BadRequestException(`${field} must be ${max} characters or fewer`);
    }
    return text;
  }

  private async getRequest(id: string) {
    const request = await this.prisma.request.findUnique({ where: { id } });
    if (!request) {
      throw new NotFoundException("Request not found");
    }
    return request;
  }

  private requireRole(actor: Actor, roles: Role[]) {
    if (!roles.includes(actor.role)) {
      throw new ForbiddenException("Role cannot perform this action");
    }
  }

  private audit(
    actorName: string,
    action: string,
    detail: string,
    client: Prisma.TransactionClient = this.prisma,
  ) {
    return client.auditEvent.create({
      data: { actorName, action, detail },
    });
  }
}
