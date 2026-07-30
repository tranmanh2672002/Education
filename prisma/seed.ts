import { PrismaPg } from '@prisma/adapter-pg';
import * as argon2 from 'argon2';
import { PrismaClient, Role } from '../src/generated/prisma/client';

const DEMO_PASSWORD = 'Demo@123456';

const demoUsers = [
  { email: 'admin@example.com', role: Role.ADMIN },
  { email: 'user01@example.com', role: Role.USER },
  { email: 'user02@example.com', role: Role.USER },
  { email: 'user03@example.com', role: Role.USER },
  { email: 'user04@example.com', role: Role.USER },
  { email: 'user05@example.com', role: Role.USER },
  { email: 'user06@example.com', role: Role.USER },
  { email: 'user07@example.com', role: Role.USER },
  { email: 'user08@example.com', role: Role.USER },
  { email: 'user09@example.com', role: Role.USER },
] as const;

async function main() {
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) {
    throw new Error('DATABASE_URL is required to seed the database');
  }

  const prisma = new PrismaClient({
    adapter: new PrismaPg({ connectionString }),
  });

  try {
    const users = await Promise.all(
      demoUsers.map(async ({ email, role }) => {
        const passwordHash = await argon2.hash(DEMO_PASSWORD);
        return prisma.user.upsert({
          where: { email },
          update: { role, passwordHash },
          create: { email, role, passwordHash },
          select: { id: true, email: true, role: true },
        });
      }),
    );

    console.log(`Seeded ${users.length} demo users.`);
    console.log(`Demo password: ${DEMO_PASSWORD}`);
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((error: unknown) => {
  console.error('Database seed failed', error);
  process.exitCode = 1;
});
