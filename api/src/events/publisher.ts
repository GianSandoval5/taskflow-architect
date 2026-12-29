import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { connect, ChannelModel, ConfirmChannel } from 'amqplib';
import { Database, required } from '../infra/database';

const QUEUE = 'taskflow.events.v1';
@Injectable()
export class OutboxPublisher implements OnModuleInit, OnModuleDestroy {
  private readonly log = new Logger(OutboxPublisher.name);
  private readonly url = required('AMQP_URL');
  private connection?: ChannelModel;
  private channel?: ConfirmChannel;
  private stopped = false;
  private timer?: NodeJS.Timeout;
  constructor(private readonly db: Database) {}
  onModuleInit() {
    void this.flush();
  }
  async onModuleDestroy() {
    this.stopped = true;
    clearTimeout(this.timer);
    await this.connection?.close().catch(() => {});
  }
  private async open() {
    if (this.channel) return this.channel;
    const conn = await connect(this.url, { timeout: 4000 });
    this.connection = conn;
    conn.on('error', () => this.log.warn('AMQP connection interrupted'));
    conn.on('close', () => {
      if (this.connection === conn) this.channel = undefined;
    });
    const channel = await conn.createConfirmChannel();
    channel.on('error', () => this.log.warn('AMQP channel interrupted'));
    channel.on('close', () => {
      if (this.channel === channel) this.channel = undefined;
    });
    await channel.assertQueue(QUEUE + '.dead', { durable: true });
    await channel.assertQueue(QUEUE, {
      durable: true,
      deadLetterExchange: '',
      deadLetterRoutingKey: QUEUE + '.dead',
    });
    this.channel = channel;
    return channel;
  }
  private async flush() {
    let delay = 500;
    try {
      const events = await this.db.outbox.findMany({
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
        take: 50,
      });
      if (events.length) {
        const channel = await this.open();
        for (const event of events) {
          channel.sendToQueue(QUEUE, Buffer.from(JSON.stringify(event.payload)), {
            messageId: event.id,
            persistent: true,
            contentType: 'application/json',
          });
        }
        // A crash after confirm and before delete may redeliver a batch.
        // The consumer advances its projection only on a higher version.
        await channel.waitForConfirms();
        await this.db.outbox.deleteMany({ where: { id: { in: events.map((e) => e.id) } } });
        delay = 0;
      }
    } catch {
      this.log.warn('Outbox retained, retry in 3s');
      this.channel = undefined;
      await this.connection?.close().catch(() => {});
      delay = 3000;
    } finally {
      if (!this.stopped) this.timer = setTimeout(() => void this.flush(), delay);
    }
  }
}
