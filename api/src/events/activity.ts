import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { Client } from 'pg';
import { Subject, filter, interval, map, merge, takeUntil, timer } from 'rxjs';
import { required } from '../infra/database';
import { Session } from '../auth/session';

interface Activity {
  ownerId: string;
  taskId: string;
  action: string;
  status: string;
  version: number;
}

@Injectable()
export class ActivityFeed implements OnModuleInit, OnModuleDestroy {
  private client?: Client;
  private readonly stream = new Subject<Activity>();
  private retry?: NodeJS.Timeout;
  private stopped = false;
  onModuleInit() {
    void this.listen();
  }
  async onModuleDestroy() {
    this.stopped = true;
    clearTimeout(this.retry);
    this.stream.complete();
    await this.client?.end();
  }
  private async listen() {
    const client = new Client({
      connectionString: required('DATABASE_URL'),
      connectionTimeoutMillis: 4000,
    });
    this.client = client;
    const reconnect = () => {
      if (this.stopped || this.client !== client) return;
      this.client = undefined;
      Logger.warn('Reconnecting to activity channel');
      void client.end().catch(() => {});
      this.retry = setTimeout(() => void this.listen(), 3000);
    };
    client.on('error', reconnect);
    client.on('end', reconnect);
    client.on('notification', ({ payload }) => {
      if (!payload) return;
      try {
        this.stream.next(JSON.parse(payload));
      } catch {
        Logger.warn('Invalid activity');
      }
    });
    try {
      await client.connect();
      await client.query('LISTEN taskflow_activity');
    } catch {
      reconnect();
    }
  }
  events(session: Session) {
    const updates = this.stream.pipe(
      filter((event) => event.ownerId === session.sub),
      map((event) => ({ data: event })),
    );
    const heartbeat = interval(15000).pipe(map(() => ({ type: 'heartbeat', data: 'ok' })));
    return merge(updates, heartbeat).pipe(
      takeUntil(timer(Math.max(0, session.exp * 1000 - Date.now()))),
    );
  }
}
