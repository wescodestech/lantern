import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { RequestStatus, Role } from "@prisma/client";
import { PrismaService } from "./prisma.service";

export type Actor = {
  displayName: string;
  role: Role;
};

@Injectable()
export class WorkflowService {
  constructor(private readonly prisma: PrismaService) {}

  listRequests() {
    return this.prisma.request.findMany({
      include: { assignment: true, handoffs: true },
      orderBy: { createdAt: "desc" },
    });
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
    const request = await this.prisma.request.create({ data: body });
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

  private audit(actorName: string, action: string, detail: string) {
    return this.prisma.auditEvent.create({
      data: { actorName, action, detail },
    });
  }
}
