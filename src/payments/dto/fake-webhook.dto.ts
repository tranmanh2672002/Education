import { IsIn, IsString, Matches } from 'class-validator';

export class FakeWebhookDto {
  @IsString()
  eventId!: string;

  @IsIn(['payment.succeeded', 'payment.failed'])
  eventType!: 'payment.succeeded' | 'payment.failed';

  @IsString()
  providerPaymentId!: string;

  @Matches(/^\d{1,18}$/)
  amount!: string;

  @Matches(/^[A-Z]{3}$/)
  currency!: string;
}
