process.env.DATABASE_URL =
  'postgresql://app:app_password@localhost:5432/nest_demo?schema=public';
process.env.JWT_ACCESS_SECRET = 'a'.repeat(32);
process.env.JWT_REFRESH_SECRET = 'r'.repeat(32);
process.env.CORS_ORIGIN = 'http://localhost:3000';
process.env.QUEUE_ENABLED = 'false';
