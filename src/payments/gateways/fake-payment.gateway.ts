import { BadRequestException, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createHmac, timingSafeEqual } from 'node:crypto';
import { PaymentStatus } from '../../generated/prisma/enums';
import {
  CreateGatewayPaymentInput,
  GatewayPayment,
  NormalizedWebhook,
  PaymentGateway,
} from './payment-gateway.interface';

@Injectable()
export class FakePaymentGateway implements PaymentGateway {
  readonly name = 'FAKE';

  constructor(private readonly config: ConfigService) {}

  createPayment(input: CreateGatewayPaymentInput): Promise<GatewayPayment> {
    const providerPaymentId = `fake_${input.paymentAttemptId}`;
    const apiUrl = this.config.getOrThrow<string>('PUBLIC_API_URL');
    return Promise.resolve({
      providerPaymentId,
      checkoutUrl: `${apiUrl}/api/v1/payments/fake/${input.paymentAttemptId}/simulate-success`,
      status: PaymentStatus.REQUIRES_ACTION,
      expiresAt: new Date(Date.now() + 30 * 60 * 1000),
    });
  }

  verifyWebhook(rawBody: Buffer, signature: string) {
    if (!signature) return false;
    const expected = this.sign(rawBody);
    const actualBuffer = Buffer.from(signature);
    const expectedBuffer = Buffer.from(expected);
    return (
      actualBuffer.length === expectedBuffer.length &&
      timingSafeEqual(actualBuffer, expectedBuffer)
    );
  }

  parseWebhook(payload: unknown): NormalizedWebhook {
    if (!payload || typeof payload !== 'object') {
      throw new BadRequestException('Invalid webhook payload');
    }
    const event = payload as Record<string, unknown>;
    const required = [
      'eventId',
      'eventType',
      'providerPaymentId',
      'amount',
      'currency',
    ];
    if (required.some((key) => typeof event[key] !== 'string')) {
      throw new BadRequestException('Invalid webhook payload');
    }
    if (
      !['payment.succeeded', 'payment.failed'].includes(String(event.eventType))
    ) {
      throw new BadRequestException('Unsupported webhook event');
    }
    return {
      eventId: String(event.eventId),
      eventType: String(event.eventType),
      providerPaymentId: String(event.providerPaymentId),
      status:
        event.eventType === 'payment.succeeded'
          ? PaymentStatus.SUCCEEDED
          : PaymentStatus.FAILED,
      amount: String(event.amount),
      currency: String(event.currency).toUpperCase(),
    };
  }

  getPaymentStatus(): Promise<PaymentStatus> {
    return Promise.resolve(PaymentStatus.PROCESSING);
  }

  sign(rawBody: Buffer) {
    return createHmac(
      'sha256',
      this.config.getOrThrow<string>('FAKE_PAYMENT_WEBHOOK_SECRET'),
    )
      .update(rawBody)
      .digest('hex');
  }
}
