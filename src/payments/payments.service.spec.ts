/* eslint-disable @typescript-eslint/no-unsafe-assignment */
import { ConfigService } from '@nestjs/config';
import {
  PaymentStatus,
  Prisma,
  PurchaseStatus,
  WebhookStatus,
} from '../generated/prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import type { PaymentGateway } from './gateways/payment-gateway.interface';
import { PaymentsService } from './payments.service';

describe('PaymentsService', () => {
  const userId = '72e7ce03-7773-46ef-b80b-64dde437538e';
  const courseId = '63c868aa-e5f5-430f-b63d-80af1fe8a612';
  const purchaseId = 'dad222f9-e8f8-420c-bcde-24bc544a69d7';
  const paymentAttemptId = '1d8e794d-2d7a-4bbc-b7ba-ddc1a1c3d2a0';
  const webhookEventId = '3dc181b7-9a69-42de-b322-2c288e11439a';
  const amount = new Prisma.Decimal('900000');

  const tx = {
    $queryRaw: jest.fn(),
    course: { findFirst: jest.fn() },
    purchase: { upsert: jest.fn(), updateMany: jest.fn() },
    paymentAttempt: {
      findUnique: jest.fn(),
      findFirst: jest.fn(),
      create: jest.fn(),
      update: jest.fn(),
      updateMany: jest.fn(),
    },
    enrollment: { upsert: jest.fn() },
    outboxEvent: { create: jest.fn() },
    paymentWebhookEvent: { findUnique: jest.fn(), update: jest.fn() },
  };
  const prisma = {
    $transaction: jest.fn((callback: (client: typeof tx) => unknown) =>
      callback(tx),
    ),
  };
  const gateway: PaymentGateway = {
    name: 'FAKE',
    createPayment: jest.fn(),
    verifyWebhook: jest.fn(),
    parseWebhook: jest.fn(),
    getPaymentStatus: jest.fn(),
  };
  const config = { getOrThrow: jest.fn().mockReturnValue('development') };
  let service: PaymentsService;

  beforeEach(() => {
    jest.clearAllMocks();
    service = new PaymentsService(
      prisma as unknown as PrismaService,
      config as unknown as ConfigService,
      gateway,
    );
  });

  it('atomically creates a purchase, payment attempt and outbox event', async () => {
    const purchase = {
      id: purchaseId,
      userId,
      courseId,
      status: PurchaseStatus.PENDING,
      amountSnapshot: amount,
      currencySnapshot: 'VND',
      courseTitleSnapshot: 'NextJS',
    };
    const paymentAttempt = { id: paymentAttemptId, purchaseId };
    tx.course.findFirst.mockResolvedValue({
      id: courseId,
      title: 'NextJS',
      priceAmount: amount,
      currency: 'VND',
    });
    tx.purchase.upsert.mockResolvedValue(purchase);
    tx.paymentAttempt.findUnique.mockResolvedValue(null);
    tx.paymentAttempt.findFirst.mockResolvedValue(null);
    tx.paymentAttempt.create.mockResolvedValue(paymentAttempt);

    await expect(
      service.checkout(userId, courseId, 'checkout-key-001'),
    ).resolves.toEqual({ purchase, paymentAttempt });
    expect(tx.paymentAttempt.create).toHaveBeenCalledTimes(1);
    expect(tx.outboxEvent.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        type: 'PAYMENT_CREATE_REQUESTED',
        aggregateId: paymentAttemptId,
      }),
    });
  });

  it('returns the same attempt for a repeated idempotency key', async () => {
    const purchase = {
      id: purchaseId,
      status: PurchaseStatus.PENDING,
      amountSnapshot: amount,
      currencySnapshot: 'VND',
    };
    const existing = {
      id: paymentAttemptId,
      idempotencyKey: 'checkout-key-001',
    };
    tx.course.findFirst.mockResolvedValue({
      id: courseId,
      title: 'NextJS',
      priceAmount: amount,
      currency: 'VND',
    });
    tx.purchase.upsert.mockResolvedValue(purchase);
    tx.paymentAttempt.findUnique.mockResolvedValue(existing);

    await expect(
      service.checkout(userId, courseId, 'checkout-key-001'),
    ).resolves.toEqual({ purchase, paymentAttempt: existing });
    expect(tx.paymentAttempt.create).not.toHaveBeenCalled();
    expect(tx.outboxEvent.create).not.toHaveBeenCalled();
  });

  it('creates enrollment once when a valid success webhook is processed', async () => {
    const normalized = {
      eventId: 'fake-event-1',
      eventType: 'payment.succeeded',
      providerPaymentId: `fake_${paymentAttemptId}`,
      status: PaymentStatus.SUCCEEDED,
      amount: '900000',
      currency: 'VND',
    } as const;
    tx.paymentWebhookEvent.findUnique.mockResolvedValue({
      id: webhookEventId,
      status: WebhookStatus.RECEIVED,
      payload: normalized,
    });
    tx.paymentAttempt.findUnique.mockResolvedValue({
      id: paymentAttemptId,
      purchaseId,
      amount,
      currency: 'VND',
      status: PaymentStatus.REQUIRES_ACTION,
      purchase: { id: purchaseId, userId, courseId },
    });
    tx.paymentWebhookEvent.update.mockResolvedValue({
      id: webhookEventId,
      status: WebhookStatus.PROCESSED,
    });
    (gateway.parseWebhook as jest.Mock).mockReturnValue(normalized);

    await service.processWebhook(webhookEventId);

    expect(tx.paymentAttempt.update).toHaveBeenCalledWith({
      where: { id: paymentAttemptId },
      data: expect.objectContaining({ status: PaymentStatus.SUCCEEDED }),
    });
    expect(tx.purchase.updateMany).toHaveBeenCalledWith({
      where: { id: purchaseId, status: PurchaseStatus.PENDING },
      data: expect.objectContaining({ status: PurchaseStatus.PAID }),
    });
    expect(tx.enrollment.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { userId_courseId: { userId, courseId } },
      }),
    );
  });

  it('rejects amount mismatch without granting enrollment', async () => {
    const normalized = {
      eventId: 'fake-event-2',
      eventType: 'payment.succeeded',
      providerPaymentId: `fake_${paymentAttemptId}`,
      status: PaymentStatus.SUCCEEDED,
      amount: '1',
      currency: 'VND',
    } as const;
    tx.paymentWebhookEvent.findUnique.mockResolvedValue({
      id: webhookEventId,
      status: WebhookStatus.RECEIVED,
      payload: normalized,
    });
    tx.paymentAttempt.findUnique.mockResolvedValue({
      amount,
      currency: 'VND',
      purchase: { userId, courseId },
    });
    tx.paymentWebhookEvent.update.mockResolvedValue({
      id: webhookEventId,
      status: WebhookStatus.REJECTED,
    });
    (gateway.parseWebhook as jest.Mock).mockReturnValue(normalized);

    await service.processWebhook(webhookEventId);

    expect(tx.paymentWebhookEvent.update).toHaveBeenCalledWith({
      where: { id: webhookEventId },
      data: expect.objectContaining({
        status: WebhookStatus.REJECTED,
        error: 'Payment amount mismatch',
      }),
    });
    expect(tx.enrollment.upsert).not.toHaveBeenCalled();
  });
});
