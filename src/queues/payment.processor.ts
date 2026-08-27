import {
  InjectQueue,
  OnWorkerEvent,
  Processor,
  WorkerHost,
} from '@nestjs/bullmq';
import { Injectable, Logger } from '@nestjs/common';
import { Job, Queue } from 'bullmq';
import { JOB_NAMES, QUEUE_NAMES } from '../payments/payment.constants';
import { PaymentsService } from '../payments/payments.service';
import { OutboxStatus } from '../generated/prisma/enums';
import { PrismaService } from '../prisma/prisma.service';

type PaymentJobData = {
  paymentAttemptId?: string;
  webhookEventId?: string;
};

@Injectable()
@Processor(QUEUE_NAMES.PAYMENT, { concurrency: 5 })
export class PaymentProcessor extends WorkerHost {
  private readonly logger = new Logger(PaymentProcessor.name);

  constructor(
    private readonly paymentsService: PaymentsService,
    private readonly prisma: PrismaService,
    @InjectQueue(QUEUE_NAMES.DEAD_LETTER)
    private readonly deadLetterQueue: Queue,
  ) {
    super();
  }

  async process(job: Job<PaymentJobData>) {
    if (job.name === JOB_NAMES.CREATE_PAYMENT && job.data.paymentAttemptId) {
      return this.paymentsService.createGatewayPayment(
        job.data.paymentAttemptId,
      );
    }
    if (job.name === JOB_NAMES.PROCESS_WEBHOOK && job.data.webhookEventId) {
      return this.paymentsService.processWebhook(job.data.webhookEventId);
    }
    throw new Error(`Unsupported or malformed payment job: ${job.name}`);
  }

  @OnWorkerEvent('failed')
  async onFailed(job: Job<PaymentJobData> | undefined, error: Error) {
    if (!job) return;
    this.logger.error(`Job ${job.id} failed: ${error.message}`);
    const maxAttempts = Number(job.opts.attempts ?? 1);
    if (job.attemptsMade < maxAttempts) return;
    if (job.id) {
      await this.prisma.outboxEvent.updateMany({
        where: { id: job.id },
        data: { status: OutboxStatus.FAILED, lastError: error.message },
      });
    }
    try {
      await this.deadLetterQueue.add(
        job.name,
        {
          originalJobId: job.id,
          data: job.data,
          failedReason: error.message,
          failedAt: new Date().toISOString(),
        },
        {
          jobId: `failed-${job.id}`,
          removeOnComplete: false,
          removeOnFail: false,
        },
      );
    } catch (deadLetterError: unknown) {
      this.logger.error(
        `Could not move job ${job.id} to dead letter: ${String(deadLetterError)}`,
      );
    }
  }
}
