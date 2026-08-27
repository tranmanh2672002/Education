import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { AdminPaymentsController } from './admin-payments.controller';
import { FakePaymentGateway } from './gateways/fake-payment.gateway';
import { PAYMENT_GATEWAY } from './payment.constants';
import { PaymentsController } from './payments.controller';
import { PaymentsService } from './payments.service';

@Module({
  imports: [AuthModule],
  controllers: [PaymentsController, AdminPaymentsController],
  providers: [
    PaymentsService,
    FakePaymentGateway,
    { provide: PAYMENT_GATEWAY, useExisting: FakePaymentGateway },
  ],
  exports: [PaymentsService],
})
export class PaymentsModule {}
