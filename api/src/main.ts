import 'reflect-metadata';
import {
  Controller,
  Module,
  Get,
  ConsoleLogger,
  ValidationPipe,
  ServiceUnavailableException,
} from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { JwtModule } from '@nestjs/jwt';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import cookieParser from 'cookie-parser';
import { NextFunction, Request, Response } from 'express';
import { Database, required } from './infra/database';
import { AuthController, AuthService } from './auth/auth';
import { SessionGuard } from './auth/session';
import { TaskController } from './tasks/task.controller';
import { TaskRepository, TaskService } from './tasks/task.service';
import { PrismaTaskRepository } from './tasks/prisma.repository';
import { OutboxPublisher } from './events/publisher';
import { ActivityFeed } from './events/activity';
import { AnalyticsController } from './events/analytics';

@Controller()
class HealthController {
  constructor(private readonly db: Database) {}
  @Get('health') async health() {
    try {
      await this.db.$queryRaw`SELECT 1`;
      return { status: 'ok' };
    } catch {
      throw new ServiceUnavailableException();
    }
  }
}

@Module({
  imports: [
    JwtModule.registerAsync({
      useFactory: () => {
        const secret = required('JWT_SECRET');
        if (secret.length < 32) throw new Error('JWT_SECRET must contain at least 32 characters');
        return { secret, signOptions: { expiresIn: 3600, issuer: 'taskflow', algorithm: 'HS256' } };
      },
    }),
  ],
  controllers: [HealthController, AuthController, TaskController, AnalyticsController],
  providers: [
    Database,
    AuthService,
    SessionGuard,
    TaskService,
    { provide: TaskRepository, useClass: PrismaTaskRepository },
    OutboxPublisher,
    ActivityFeed,
  ],
})
class AppModule {}

async function main() {
  const app = await NestFactory.create(AppModule, { logger: new ConsoleLogger({ json: true }) });
  app.enableShutdownHooks();
  app.setGlobalPrefix('api');
  app.use(cookieParser());
  app.use((req: Request, res: Response, next: NextFunction) => {
    res.setHeader('Cache-Control', 'no-store');
    if (!['GET', 'HEAD'].includes(req.method)) {
      if (
        req.headers['sec-fetch-site'] === 'cross-site' ||
        (req.headers.origin &&
          !['http://' + req.headers.host, 'https://' + req.headers.host].includes(
            req.headers.origin,
          ))
      )
        return res.status(403).json({ message: 'Origen no permitido.' });
      if (['POST', 'PATCH'].includes(req.method) && !req.is('application/json'))
        return res.status(415).json({ message: 'Se requiere JSON.' });
    }
    next();
  });
  app.useGlobalPipes(
    new ValidationPipe({ transform: true, whitelist: true, forbidNonWhitelisted: true }),
  );
  const config = new DocumentBuilder()
    .setTitle('TaskFlow')
    .setVersion('1.0')
    .setDescription(
      'Usa POST /api/auth/register o login en esta página. El navegador envía la cookie de sesión automáticamente.',
    )
    .addCookieAuth('taskflow')
    .build();
  SwaggerModule.setup('api/docs', app, SwaggerModule.createDocument(app, config));
  await app.listen(3000, '0.0.0.0');
}
void main();
