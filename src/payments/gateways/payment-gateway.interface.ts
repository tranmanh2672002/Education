import { PaymentStatus } from '../../generated/prisma/enums';

export type CreateGatewayPaymentInput = {
  paymentAttemptId: string;
  amount: string;
  currency: string;
  description: string;
};

export type GatewayPayment = {
  providerPaymentId: string;
  checkoutUrl: string;
  status: PaymentStatus;
  expiresAt: Date;
};

export type NormalizedWebhook = {
  eventId: string;
  eventType: string;
  providerPaymentId: string;
  status: Extract<PaymentStatus, 'SUCCEEDED' | 'FAILED'>;
  amount: string;
  currency: string;
};

export interface PaymentGateway {
  readonly name: string;
  createPayment(input: CreateGatewayPaymentInput): Promise<GatewayPayment>;
  verifyWebhook(rawBody: Buffer, signature: string): boolean;
  parseWebhook(payload: unknown): NormalizedWebhook;
  getPaymentStatus(providerPaymentId: string): Promise<PaymentStatus>;
}
