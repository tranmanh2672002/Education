import { BullModule } from '@nestjs/bullmq';
import { DynamicModule, Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { PaymentsModule } from '../payments/payments.module';
import { QUEUE_NAMES } from '../payments/payment.constants';
import { OutboxPublisher } from './outbox.publisher';
import { PaymentProcessor } from './payment.processor';
import { ReconciliationProcessor } from './reconciliation.processor';
import { ReconciliationScheduler } from './reconciliation.scheduler';
import { redisConnection } from './redis-connection';

@Module({})
export class QueuesModule {
  static register(): DynamicModule {
    if (process.env.QUEUE_ENABLED === 'false') return { module: QueuesModule };
    return {
      module: QueuesModule,
      imports: [
        ConfigModule,
        PaymentsModule,
        BullModule.forRootAsync({
          inject: [ConfigService],
          useFactory: (config: ConfigService) => ({
            connection: redisConnection(config.getOrThrow<string>('REDIS_URL')),
          }),
        }),
        BullModule.registerQueue(
          { name: QUEUE_NAMES.PAYMENT },
          { name: QUEUE_NAMES.RECONCILIATION },
          { name: QUEUE_NAMES.DEAD_LETTER },
        ),
      ],
      providers: [
        OutboxPublisher,
        PaymentProcessor,
        ReconciliationProcessor,
        ReconciliationScheduler,
      ],
    };
  }
}
