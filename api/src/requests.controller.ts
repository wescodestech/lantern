import {
  Body,
  Controller,
  Get,
  Headers,
  Param,
  Post,
  UnauthorizedException,
} from "@nestjs/common";
import { JwtService } from "@nestjs/jwt";
import { Role } from "@prisma/client";
import { WorkflowService } from "./workflow.service";

@Controller()
export class RequestsController {
  constructor(
    private readonly workflow: WorkflowService,
    private readonly jwt: JwtService,
  ) {}

  @Get("requests")
  listRequests(@Headers("authorization") authorization?: string) {
    this.actor(authorization);
    return this.workflow.listRequests();
  }

  @Get("units")
  listUnits(@Headers("authorization") authorization?: string) {
    this.actor(authorization);
    return this.workflow.listUnits();
  }

  @Post("requests")
  createRequest(
    @Headers("authorization") authorization: string | undefined,
    @Body()
    body: {
      kind: string;
      patientRef: string;
      origin: string;
      destination: string;
      severity: string;
    },
  ) {
    return this.workflow.createRequest(this.actor(authorization), body);
  }

  @Post("requests/:id/assign")
  assign(
    @Headers("authorization") authorization: string | undefined,
    @Param("id") id: string,
    @Body() body: { unitId: string },
  ) {
    return this.workflow.assign(this.actor(authorization), id, body.unitId);
  }

  @Post("requests/:id/handoff")
  handoff(
    @Headers("authorization") authorization: string | undefined,
    @Param("id") id: string,
    @Body() body: { note: string },
  ) {
    return this.workflow.handoff(this.actor(authorization), id, body.note);
  }

  @Post("requests/:id/escalate")
  escalate(
    @Headers("authorization") authorization: string | undefined,
    @Param("id") id: string,
    @Body() body?: { reason?: string },
  ) {
    return this.workflow.escalate(this.actor(authorization), id, body?.reason ?? "");
  }

  @Post("requests/:id/escalation/acknowledge")
  acknowledge(
    @Headers("authorization") authorization: string | undefined,
    @Param("id") id: string,
    @Body() body?: { directive?: string },
  ) {
    return this.workflow.acknowledge(this.actor(authorization), id, body?.directive ?? "");
  }

  private actor(authorization?: string) {
    const token = authorization?.replace("Bearer ", "");
    if (!token) {
      throw new UnauthorizedException("Missing token");
    }
    try {
      const payload = this.jwt.verify(token) as {
        displayName: string;
        role: Role;
      };
      return { displayName: payload.displayName, role: payload.role };
    } catch {
      throw new UnauthorizedException("Invalid token");
    }
  }
}
