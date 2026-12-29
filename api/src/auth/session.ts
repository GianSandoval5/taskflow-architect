import {
  CanActivate,
  ExecutionContext,
  Injectable,
  UnauthorizedException,
  createParamDecorator,
} from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { Request } from 'express';

export interface Session {
  sub: string;
  email: string;
  exp: number;
}
type AuthenticatedRequest = Request & { user: Session };
export const CurrentUser = createParamDecorator(
  (_: unknown, ctx: ExecutionContext) => ctx.switchToHttp().getRequest<AuthenticatedRequest>().user,
);

@Injectable()
export class SessionGuard implements CanActivate {
  constructor(private readonly jwt: JwtService) {}
  async canActivate(context: ExecutionContext) {
    const request = context.switchToHttp().getRequest<AuthenticatedRequest>();
    const token = request.cookies?.taskflow;
    if (!token) throw new UnauthorizedException('Inicia sesión para continuar.');
    try {
      request.user = await this.jwt.verifyAsync<Session>(token, {
        algorithms: ['HS256'],
        issuer: 'taskflow',
      });
      return true;
    } catch {
      throw new UnauthorizedException('La sesión expiró. Vuelve a ingresar.');
    }
  }
}
