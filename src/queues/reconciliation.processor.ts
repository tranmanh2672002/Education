import { Processor, WorkerHost } from '@nestjs/bullmq';
import { Injectable } from '@nestjs/common';
import { Job } from 'bullmq';
import { JOB_NAMES, QUEUE_NAMES } from '../payments/payment.constants';
import { PaymentsService } from '../payments/payments.service';

@Injectable()
@Processor(QUEUE_NAMES.RECONCILIATION, { concurrency: 1 })
export class ReconciliationProcessor extends WorkerHost {
  constructor(private readonly paymentsService: PaymentsService) {
    super();
  }

  process(job: Job) {
    if (job.name !== JOB_NAMES.RECONCILE) {
      throw new Error(`Unsupported reconciliation job: ${job.name}`);
    }
    return this.paymentsService.reconcileStalePayments();
  }
}
