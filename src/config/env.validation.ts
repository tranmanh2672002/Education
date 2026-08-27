import Joi from 'joi';

const schema = Joi.object({
  NODE_ENV: Joi.string()
    .valid('development', 'test', 'production')
    .default('development'),
  PORT: Joi.number().port().default(3000),
  DATABASE_URL: Joi.string().uri().required(),
  JWT_ACCESS_SECRET: Joi.string().min(32).required(),
  JWT_REFRESH_SECRET: Joi.string().min(32).required(),
  JWT_ACCESS_TTL_SECONDS: Joi.number().integer().positive().default(900),
  JWT_REFRESH_TTL_SECONDS: Joi.number().integer().positive().default(604800),
  CORS_ORIGIN: Joi.string().default('http://localhost:3000'),
  PUBLIC_API_URL: Joi.string().uri().default('http://localhost:3000'),
  QUEUE_ENABLED: Joi.boolean().default(true),
  REDIS_URL: Joi.string().uri().default('redis://localhost:6379/0'),
  OUTBOX_POLL_INTERVAL_MS: Joi.number().integer().min(100).default(1000),
  FAKE_PAYMENT_WEBHOOK_SECRET: Joi.string()
    .min(32)
    .default('dev-fake-payment-secret-change-me-000000'),
}).unknown(true);

export function validateEnvironment(config: Record<string, unknown>) {
  const result = schema.validate(config, {
    abortEarly: false,
  }) as Joi.ValidationResult<Record<string, unknown>>;
  if (result.error) {
    throw new Error(`Environment validation failed: ${result.error.message}`);
  }
  return result.value;
}
