export const PAYMENT_GATEWAY = Symbol('PAYMENT_GATEWAY');

export const OUTBOX_TYPES = {
  PAYMENT_CREATE_REQUESTED: 'PAYMENT_CREATE_REQUESTED',
  PAYMENT_WEBHOOK_RECEIVED: 'PAYMENT_WEBHOOK_RECEIVED',
} as const;

export const QUEUE_NAMES = {
  PAYMENT: 'payment',
  RECONCILIATION: 'payment-reconciliation',
  DEAD_LETTER: 'payment-dead-letter',
} as const;

export const JOB_NAMES = {
  CREATE_PAYMENT: 'create-payment',
  PROCESS_WEBHOOK: 'process-webhook',
  RECONCILE: 'reconcile-stale-payments',
} as const;
