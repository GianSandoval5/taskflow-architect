import {
  Controller,
  Post,
  Get,
  UseGuards,
  Body,
  Res,
  HttpCode,
  ConflictException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { ApiProperty, ApiTags, ApiCookieAuth } from '@nestjs/swagger';
import { JwtService } from '@nestjs/jwt';
import { Prisma } from '@prisma/client';
import { Response } from 'express';
import { IsEmail, Length, MaxLength, IsString } from 'class-validator';
import { Transform } from 'class-transformer';
import { randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import { Database } from '../infra/database';
import { CurrentUser, Session, SessionGuard } from './session';

const derive = promisify(scrypt);
const cookie = {
  httpOnly: true,
  sameSite: 'strict' as const,
  secure: process.env.COOKIE_SECURE === 'true',
  path: '/api',
};

export class Credentials {
  @ApiProperty({ example: 'demo@example.org' })
  @Transform(({ value }) => (typeof value === 'string' ? value.trim().toLowerCase() : value))
  @IsEmail({}, { message: 'Ingresa un correo válido.' })
  @MaxLength(254)
  email!: string;
  @ApiProperty({ minLength: 10, maxLength: 128, format: 'password' })
  @IsString()
  @Length(10, 128, { message: 'Usa entre 10 y 128 caracteres para la contraseña.' })
  password!: string;
}

@Injectable()
export class AuthService {
  constructor(
    private readonly db: Database,
    private readonly jwt: JwtService,
  ) {}
  async register({ email, password }: Credentials) {
    const salt = randomBytes(16).toString('hex');
    const key = (await derive(password, salt, 64)) as Buffer;
    try {
      return await this.db.user.create({
        data: { email, passwordHash: salt + ':' + key.toString('hex') },
        select: { id: true, email: true },
      });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002')
        throw new ConflictException('Ese correo ya está registrado.');
      throw error;
    }
  }
  async authenticate({ email, password }: Credentials) {
    const user = await this.db.user.findUnique({ where: { email } });
    const [salt, hash] = user?.passwordHash.split(':') ?? [];
    const key = (await derive(password, salt ?? randomBytes(16), 64)) as Buffer;
    if (!user || !hash || !timingSafeEqual(key, Buffer.from(hash, 'hex')))
      throw new UnauthorizedException('Correo o contraseña incorrectos.');
    return user;
  }
  async start(user: { id: string; email: string }, res: Response) {
    const token = await this.jwt.signAsync({ sub: user.id, email: user.email });
    res.cookie('taskflow', token, { ...cookie, maxAge: 3600000 });
    return { email: user.email };
  }
}

@ApiTags('Sesión')
@Controller('auth')
export class AuthController {
  constructor(private readonly auth: AuthService) {}
  @Post('register')
  async register(@Body() data: Credentials, @Res({ passthrough: true }) res: Response) {
    return this.auth.start(await this.auth.register(data), res);
  }
  @Post('login')
  @HttpCode(200)
  async login(@Body() data: Credentials, @Res({ passthrough: true }) res: Response) {
    return this.auth.start(await this.auth.authenticate(data), res);
  }
  @Post('logout')
  @HttpCode(204)
  logout(@Res({ passthrough: true }) res: Response) {
    res.clearCookie('taskflow', cookie);
  }
  @Get('me')
  @UseGuards(SessionGuard)
  @ApiCookieAuth()
  me(@CurrentUser() session: Session) {
    return { email: session.email };
  }
}
