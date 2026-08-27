import {
  Injectable,
  Logger,
  OnApplicationBootstrap,
  OnApplicationShutdown,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectQueue } from '@nestjs/bullmq';
import { Queue } from 'bullmq';
import { OutboxStatus, Prisma } from '../generated/prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import {
  JOB_NAMES,
  OUTBOX_TYPES,
  QUEUE_NAMES,
} from '../payments/payment.constants';

type ClaimedOutbox = {
  id: string;
  type: string;
  aggregateId: string;
  payload: Prisma.JsonValue;
  attempts: number;
};

@Injectable()
export class OutboxPublisher
  implements OnApplicationBootstrap, OnApplicationShutdown
{
  private readonly logger = new Logger(OutboxPublisher.name);
  private timer?: NodeJS.Timeout;
  private running = false;

  constructor(
    private readonly prisma: PrismaService,
    private readonly config: ConfigService,
    @InjectQueue(QUEUE_NAMES.PAYMENT) private readonly paymentQueue: Queue,
  ) {}

  onApplicationBootstrap() {
    const interval = this.config.getOrThrow<number>('OUTBOX_POLL_INTERVAL_MS');
    this.timer = setInterval(() => void this.publishBatch(), interval);
    this.timer.unref();
    void this.publishBatch();
  }

  onApplicationShutdown() {
    if (this.timer) clearInterval(this.timer);
  }

  async publishBatch() {
    if (this.running) return;
    this.running = true;
    try {
      const events = await this.prisma.$queryRaw<ClaimedOutbox[]>`
        UPDATE outbox_events
        SET "lockedAt" = NOW(), attempts = attempts + 1
        WHERE id IN (
          SELECT id FROM outbox_events
          WHERE status = 'PENDING'::"OutboxStatus"
            AND "availableAt" <= NOW()
            AND ("lockedAt" IS NULL OR "lockedAt" < NOW() - INTERVAL '2 minutes')
          ORDER BY "createdAt"
          FOR UPDATE SKIP LOCKED
          LIMIT 50
        )
        RETURNING id, type, "aggregateId", payload, attempts
      `;
      for (const event of events) await this.publish(event);
    } finally {
      this.running = false;
    }
  }

  private async publish(event: ClaimedOutbox) {
    try {
      const jobName = this.jobName(event.type);
      await this.paymentQueue.add(jobName, event.payload, {
        jobId: event.id,
        attempts: 8,
        backoff: { type: 'exponential', delay: 1000, jitter: 0.5 },
        removeOnComplete: { age: 86_400, count: 10_000 },
        removeOnFail: { age: 604_800, count: 10_000 },
      });
      await this.prisma.outboxEvent.update({
        where: { id: event.id },
        data: {
          status: OutboxStatus.PUBLISHED,
          publishedAt: new Date(),
          lockedAt: null,
          lastError: null,
        },
      });
    } catch (error: unknown) {
      const permanentlyFailed = event.attempts >= 20;
      const delaySeconds = Math.min(300, 2 ** Math.min(event.attempts, 8));
      await this.prisma.outboxEvent.update({
        where: { id: event.id },
        data: {
          status: permanentlyFailed
            ? OutboxStatus.FAILED
            : OutboxStatus.PENDING,
          lockedAt: null,
          availableAt: new Date(Date.now() + delaySeconds * 1000),
          lastError: error instanceof Error ? error.message : String(error),
        },
      });
      this.logger.error(`Could not publish outbox event ${event.id}`);
    }
  }

  private jobName(type: string) {
    if (type === OUTBOX_TYPES.PAYMENT_CREATE_REQUESTED) {
      return JOB_NAMES.CREATE_PAYMENT;
    }
    if (type === OUTBOX_TYPES.PAYMENT_WEBHOOK_RECEIVED) {
      return JOB_NAMES.PROCESS_WEBHOOK;
    }
    throw new Error(`Unsupported outbox event type: ${type}`);
  }
}
