import {
  Controller,
  Get,
  Header,
  ServiceUnavailableException,
  Sse,
  UseGuards,
} from '@nestjs/common';
import { ApiTags, ApiCookieAuth, ApiProduces } from '@nestjs/swagger';
import { ActivityFeed } from './activity';
import { SessionGuard, Session, CurrentUser } from '../auth/session';
import { required } from '../infra/database';

@ApiTags('Analítica')
@ApiCookieAuth()
@UseGuards(SessionGuard)
@Controller()
export class AnalyticsController {
  private readonly worker = required('WORKER_URL');
  constructor(private readonly feed: ActivityFeed) {}
  @Sse('events') events(@CurrentUser() user: Session) {
    return this.feed.events(user);
  }
  @Get('reports') report(@CurrentUser() user: Session) {
    return this.request(user, 'json');
  }
  @Get('reports.csv')
  @ApiProduces('text/csv')
  @Header('Content-Type', 'text/csv; charset=utf-8')
  @Header('Content-Disposition', 'attachment; filename="taskflow.csv"')
  csv(@CurrentUser() user: Session) {
    return this.request(user, 'csv');
  }
  private async request(user: Session, format: 'csv' | 'json') {
    try {
      const res = await fetch(
        this.worker + '/reports/' + encodeURIComponent(user.sub) + '?format=' + format,
        { signal: AbortSignal.timeout(4000) },
      );
      if (!res.ok) throw new Error();
      return format === 'csv' ? await res.text() : await res.json();
    } catch {
      throw new ServiceUnavailableException(
        'El reporte no está disponible. Intenta nuevamente en unos segundos.',
      );
    }
  }
}
