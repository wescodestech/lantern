import { Module } from "@nestjs/common";
import { JwtModule } from "@nestjs/jwt";
import { AuthController } from "./auth.controller";
import { HealthController } from "./health.controller";
import { PrismaService } from "./prisma.service";
import { RequestsController } from "./requests.controller";
import { WorkflowService } from "./workflow.service";

@Module({
  imports: [
    JwtModule.register({
      secret: process.env.JWT_SECRET || "lantern-local-demo",
      signOptions: { expiresIn: "12h" },
    }),
  ],
  controllers: [HealthController, AuthController, RequestsController],
  providers: [PrismaService, WorkflowService],
})
export class AppModule {}
