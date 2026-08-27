import { InjectQueue } from '@nestjs/bullmq';
import { Injectable, OnApplicationBootstrap } from '@nestjs/common';
import { Queue } from 'bullmq';
import { JOB_NAMES, QUEUE_NAMES } from '../payments/payment.constants';

@Injectable()
export class ReconciliationScheduler implements OnApplicationBootstrap {
  constructor(
    @InjectQueue(QUEUE_NAMES.RECONCILIATION) private readonly queue: Queue,
  ) {}

  async onApplicationBootstrap() {
    await this.queue.upsertJobScheduler(
      'scheduled-payment-reconciliation',
      { every: 5 * 60 * 1000 },
      {
        name: JOB_NAMES.RECONCILE,
        data: {},
        opts: {
          attempts: 5,
          backoff: { type: 'exponential', delay: 5000, jitter: 0.5 },
          removeOnComplete: { age: 86_400, count: 1000 },
          removeOnFail: false,
        },
      },
    );
  }
}
