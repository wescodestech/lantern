import { Body, Controller, Post, UnauthorizedException } from "@nestjs/common";
import { JwtService } from "@nestjs/jwt";
import * as bcrypt from "bcryptjs";
import { PrismaService } from "./prisma.service";

@Controller("auth")
export class AuthController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly jwt: JwtService,
  ) {}

  @Post("login")
  async login(@Body() body: { username?: string; password?: string }) {
    const user = await this.prisma.user.findUnique({
      where: { username: body.username || "" },
    });
    if (!user || !(await bcrypt.compare(body.password || "", user.passwordHash))) {
      throw new UnauthorizedException("Invalid credentials");
    }
    return {
      token: await this.jwt.signAsync({
        sub: user.id,
        username: user.username,
        role: user.role,
        displayName: user.displayName,
      }),
      user: {
        username: user.username,
        role: user.role,
        displayName: user.displayName,
      },
    };
  }
}
