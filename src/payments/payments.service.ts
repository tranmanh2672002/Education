import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  OutboxStatus,
  PaymentStatus,
  Prisma,
  PurchaseStatus,
  WebhookStatus,
} from '../generated/prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { OUTBOX_TYPES, PAYMENT_GATEWAY } from './payment.constants';
import type {
  NormalizedWebhook,
  PaymentGateway,
} from './gateways/payment-gateway.interface';

const ACTIVE_PAYMENT_STATUSES: PaymentStatus[] = [
  PaymentStatus.CREATED,
  PaymentStatus.REQUIRES_ACTION,
  PaymentStatus.PROCESSING,
];

const UNSUCCESSFUL_TERMINAL_STATUSES: PaymentStatus[] = [
  PaymentStatus.FAILED,
  PaymentStatus.CANCELLED,
  PaymentStatus.EXPIRED,
];

@Injectable()
export class PaymentsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly config: ConfigService,
    @Inject(PAYMENT_GATEWAY) private readonly gateway: PaymentGateway,
  ) {}

  async checkout(userId: string, courseId: string, idempotencyKey: string) {
    if (!/^[A-Za-z0-9._:-]{8,128}$/.test(idempotencyKey)) {
      throw new BadRequestException(
        'Idempotency-Key must contain 8-128 safe characters',
      );
    }

    return this.withTransactionRetry(() =>
      this.prisma.$transaction(
        async (tx) => {
          const course = await tx.course.findFirst({
            where: { id: courseId, status: 'ACTIVE', deletedAt: null },
          });
          if (!course) throw new NotFoundException('Course not found');

          const purchase = await tx.purchase.upsert({
            where: { userId_courseId: { userId, courseId } },
            update: {},
            create: {
              userId,
              courseId,
              amountSnapshot: course.priceAmount,
              currencySnapshot: course.currency,
              courseTitleSnapshot: course.title,
            },
          });
          await tx.$queryRaw`SELECT id FROM purchases WHERE id = ${purchase.id}::uuid FOR UPDATE`;

          const existingByKey = await tx.paymentAttempt.findUnique({
            where: {
              purchaseId_idempotencyKey: {
                purchaseId: purchase.id,
                idempotencyKey,
              },
            },
          });
          if (existingByKey) return { purchase, paymentAttempt: existingByKey };
          if (purchase.status === PurchaseStatus.PAID) {
            const succeededAttempt = await tx.paymentAttempt.findFirst({
              where: {
                purchaseId: purchase.id,
                status: PaymentStatus.SUCCEEDED,
              },
              orderBy: { succeededAt: 'desc' },
            });
            return { purchase, paymentAttempt: succeededAttempt };
          }

          const activeAttempt = await tx.paymentAttempt.findFirst({
            where: {
              purchaseId: purchase.id,
              status: { in: ACTIVE_PAYMENT_STATUSES },
              OR: [{ expiresAt: null }, { expiresAt: { gt: new Date() } }],
            },
            orderBy: { createdAt: 'desc' },
          });
          if (activeAttempt) return { purchase, paymentAttempt: activeAttempt };

          await tx.paymentAttempt.updateMany({
            where: {
              purchaseId: purchase.id,
              status: { in: ACTIVE_PAYMENT_STATUSES },
              expiresAt: { lte: new Date() },
            },
            data: { status: PaymentStatus.EXPIRED },
          });
          const paymentAttempt = await tx.paymentAttempt.create({
            data: {
              purchaseId: purchase.id,
              provider: this.gateway.name,
              idempotencyKey,
              amount: purchase.amountSnapshot,
              currency: purchase.currencySnapshot,
            },
          });
          await tx.outboxEvent.create({
            data: {
              type: OUTBOX_TYPES.PAYMENT_CREATE_REQUESTED,
              aggregateType: 'PaymentAttempt',
              aggregateId: paymentAttempt.id,
              payload: { paymentAttemptId: paymentAttempt.id },
            },
          });
          return { purchase, paymentAttempt };
        },
        { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
      ),
    );
  }

  listPurchases(userId: string) {
    return this.prisma.purchase.findMany({
      where: { userId },
      include: {
        course: true,
        enrollment: true,
        paymentAttempts: { orderBy: { createdAt: 'desc' }, take: 1 },
      },
      orderBy: { createdAt: 'desc' },
    });
  }

  async getPurchase(userId: string, id: string) {
    const purchase = await this.prisma.purchase.findFirst({
      where: { id, userId },
      include: {
        course: true,
        enrollment: true,
        paymentAttempts: { orderBy: { createdAt: 'desc' } },
      },
    });
    if (!purchase) throw new NotFoundException('Purchase not found');
    return purchase;
  }

  listEnrollments(userId: string) {
    return this.prisma.enrollment.findMany({
      where: { userId },
      include: { course: true },
      orderBy: { enrolledAt: 'desc' },
    });
  }

  async createGatewayPayment(paymentAttemptId: string) {
    const attempt = await this.prisma.paymentAttempt.findUnique({
      where: { id: paymentAttemptId },
      include: { purchase: true },
    });
    if (!attempt) throw new NotFoundException('Payment attempt not found');
    if (attempt.status !== PaymentStatus.CREATED) return attempt;

    const created = await this.gateway.createPayment({
      paymentAttemptId: attempt.id,
      amount: attempt.amount.toString(),
      currency: attempt.currency,
      description: attempt.purchase.courseTitleSnapshot,
    });
    return this.prisma.paymentAttempt.update({
      where: { id: attempt.id },
      data: {
        providerPaymentId: created.providerPaymentId,
        checkoutUrl: created.checkoutUrl,
        status: created.status,
        expiresAt: created.expiresAt,
      },
    });
  }

  async receiveWebhook(rawBody: Buffer, signature: string, payload: unknown) {
    if (!this.gateway.verifyWebhook(rawBody, signature)) {
      throw new UnauthorizedException('Invalid webhook signature');
    }
    const normalized = this.gateway.parseWebhook(payload);
    try {
      return await this.prisma.$transaction(async (tx) => {
        const existing = await tx.paymentWebhookEvent.findUnique({
          where: {
            provider_providerEventId: {
              provider: this.gateway.name,
              providerEventId: normalized.eventId,
            },
          },
        });
        if (existing) return existing;
        const event = await tx.paymentWebhookEvent.create({
          data: {
            provider: this.gateway.name,
            providerEventId: normalized.eventId,
            eventType: normalized.eventType,
            payload: { ...normalized },
          },
        });
        await tx.outboxEvent.create({
          data: {
            type: OUTBOX_TYPES.PAYMENT_WEBHOOK_RECEIVED,
            aggregateType: 'PaymentWebhookEvent',
            aggregateId: event.id,
            payload: { webhookEventId: event.id },
          },
        });
        return event;
      });
    } catch (error: unknown) {
      if (this.isPrismaError(error, 'P2002')) {
        return this.prisma.paymentWebhookEvent.findUniqueOrThrow({
          where: {
            provider_providerEventId: {
              provider: this.gateway.name,
              providerEventId: normalized.eventId,
            },
          },
        });
      }
      throw error;
    }
  }

  async processWebhook(webhookEventId: string) {
    return this.withTransactionRetry(() =>
      this.prisma.$transaction(
        async (tx) => {
          await tx.$queryRaw`SELECT id FROM payment_webhook_events WHERE id = ${webhookEventId}::uuid FOR UPDATE`;
          const event = await tx.paymentWebhookEvent.findUnique({
            where: { id: webhookEventId },
          });
          if (!event) throw new NotFoundException('Webhook event not found');
          if (event.status !== WebhookStatus.RECEIVED) return event;

          const normalized = this.gateway.parseWebhook(event.payload);
          const attempt = await tx.paymentAttempt.findUnique({
            where: { providerPaymentId: normalized.providerPaymentId },
            include: { purchase: true },
          });
          const rejection = this.webhookRejection(attempt, normalized);
          if (rejection || !attempt) {
            return tx.paymentWebhookEvent.update({
              where: { id: event.id },
              data: {
                status: WebhookStatus.REJECTED,
                error: rejection ?? 'Payment attempt not found',
                processedAt: new Date(),
              },
            });
          }

          if (
            normalized.status === PaymentStatus.SUCCEEDED &&
            attempt.status !== PaymentStatus.SUCCEEDED
          ) {
            const paidAt = new Date();
            await tx.paymentAttempt.update({
              where: { id: attempt.id },
              data: { status: PaymentStatus.SUCCEEDED, succeededAt: paidAt },
            });
            await tx.purchase.updateMany({
              where: { id: attempt.purchaseId, status: PurchaseStatus.PENDING },
              data: { status: PurchaseStatus.PAID, paidAt },
            });
            await tx.enrollment.upsert({
              where: {
                userId_courseId: {
                  userId: attempt.purchase.userId,
                  courseId: attempt.purchase.courseId,
                },
              },
              update: {},
              create: {
                userId: attempt.purchase.userId,
                courseId: attempt.purchase.courseId,
                purchaseId: attempt.purchaseId,
              },
            });
          } else if (
            normalized.status === PaymentStatus.FAILED &&
            attempt.status !== PaymentStatus.SUCCEEDED
          ) {
            await tx.paymentAttempt.update({
              where: { id: attempt.id },
              data: { status: PaymentStatus.FAILED },
            });
          }
          return tx.paymentWebhookEvent.update({
            where: { id: event.id },
            data: { status: WebhookStatus.PROCESSED, processedAt: new Date() },
          });
        },
        { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
      ),
    );
  }

  async reconcileStalePayments() {
    const staleBefore = new Date(Date.now() - 10 * 60 * 1000);
    const attempts = await this.prisma.paymentAttempt.findMany({
      where: {
        status: { in: ACTIVE_PAYMENT_STATUSES },
        providerPaymentId: { not: null },
        updatedAt: { lt: staleBefore },
      },
      take: 100,
    });
    for (const attempt of attempts) {
      const status = await this.gateway.getPaymentStatus(
        attempt.providerPaymentId!,
      );
      await this.applyReconciledStatus(attempt.id, status);
    }
    return { checked: attempts.length };
  }

  adminListFailures() {
    return Promise.all([
      this.prisma.paymentAttempt.findMany({
        where: { status: PaymentStatus.FAILED },
        include: { purchase: { include: { user: true, course: true } } },
        orderBy: { updatedAt: 'desc' },
        take: 100,
      }),
      this.prisma.outboxEvent.findMany({
        where: { status: OutboxStatus.FAILED },
        orderBy: { createdAt: 'desc' },
        take: 100,
      }),
      this.prisma.paymentWebhookEvent.findMany({
        where: { status: WebhookStatus.REJECTED },
        orderBy: { receivedAt: 'desc' },
        take: 100,
      }),
    ]).then(([payments, outboxEvents, webhookEvents]) => ({
      payments,
      outboxEvents,
      webhookEvents,
    }));
  }

  async replayOutboxEvent(id: string) {
    const event = await this.prisma.outboxEvent.findUnique({ where: { id } });
    if (!event) throw new NotFoundException('Outbox event not found');
    return this.prisma.outboxEvent.create({
      data: {
        type: event.type,
        aggregateType: event.aggregateType,
        aggregateId: event.aggregateId,
        payload: event.payload as Prisma.InputJsonValue,
      },
    });
  }

  async simulateSuccess(userId: string, paymentAttemptId: string) {
    if (this.config.getOrThrow<string>('NODE_ENV') === 'production') {
      throw new ForbiddenException('Fake payments are disabled in production');
    }
    const attempt = await this.prisma.paymentAttempt.findFirst({
      where: { id: paymentAttemptId, purchase: { userId } },
    });
    if (!attempt?.providerPaymentId) {
      throw new ConflictException('Payment is not ready');
    }
    const payload = {
      eventId: `fake_event_${attempt.id}`,
      eventType: 'payment.succeeded',
      providerPaymentId: attempt.providerPaymentId,
      amount: attempt.amount.toString(),
      currency: attempt.currency,
    };
    const rawBody = Buffer.from(JSON.stringify(payload));
    const signature = (
      this.gateway as PaymentGateway & { sign(body: Buffer): string }
    ).sign(rawBody);
    return this.receiveWebhook(rawBody, signature, payload);
  }

  private webhookRejection(
    attempt: { amount: Prisma.Decimal; currency: string } | null,
    event: NormalizedWebhook,
  ) {
    if (!attempt) return 'Payment attempt not found';
    if (!attempt.amount.equals(event.amount)) return 'Payment amount mismatch';
    if (attempt.currency !== event.currency) return 'Payment currency mismatch';
    return null;
  }

  private applyReconciledStatus(
    paymentAttemptId: string,
    status: PaymentStatus,
  ) {
    return this.withTransactionRetry(() =>
      this.prisma.$transaction(
        async (tx) => {
          await tx.$queryRaw`SELECT id FROM payment_attempts WHERE id = ${paymentAttemptId}::uuid FOR UPDATE`;
          const attempt = await tx.paymentAttempt.findUnique({
            where: { id: paymentAttemptId },
            include: { purchase: true },
          });
          if (!attempt || attempt.status === PaymentStatus.SUCCEEDED) return;
          if (status === PaymentStatus.SUCCEEDED) {
            const paidAt = new Date();
            await tx.paymentAttempt.update({
              where: { id: attempt.id },
              data: { status, succeededAt: paidAt },
            });
            await tx.purchase.updateMany({
              where: { id: attempt.purchaseId, status: PurchaseStatus.PENDING },
              data: { status: PurchaseStatus.PAID, paidAt },
            });
            await tx.enrollment.upsert({
              where: {
                userId_courseId: {
                  userId: attempt.purchase.userId,
                  courseId: attempt.purchase.courseId,
                },
              },
              update: {},
              create: {
                userId: attempt.purchase.userId,
                courseId: attempt.purchase.courseId,
                purchaseId: attempt.purchaseId,
              },
            });
            return;
          }
          if (UNSUCCESSFUL_TERMINAL_STATUSES.includes(status)) {
            await tx.paymentAttempt.update({
              where: { id: attempt.id },
              data: { status },
            });
            return;
          }
          if (ACTIVE_PAYMENT_STATUSES.includes(status)) {
            await tx.paymentAttempt.update({
              where: { id: attempt.id },
              data: { status },
            });
          }
        },
        { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
      ),
    );
  }

  private async withTransactionRetry<T>(operation: () => Promise<T>) {
    const maxAttempts = 5;
    for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
      try {
        return await operation();
      } catch (error: unknown) {
        if (!this.isPrismaError(error, 'P2034') || attempt === maxAttempts) {
          throw error;
        }
        await new Promise((resolve) =>
          setTimeout(resolve, attempt * 20 + Math.floor(Math.random() * 30)),
        );
      }
    }
    throw new Error('Transaction retry exhausted');
  }

  private isPrismaError(error: unknown, code: string) {
    return (
      typeof error === 'object' &&
      error !== null &&
      'code' in error &&
      (error as { code?: string }).code === code
    );
  }
}
