import { PrismaPg } from '@prisma/adapter-pg';
import * as argon2 from 'argon2';
import {
  CourseStatus,
  PrismaClient,
  Role,
} from '../src/generated/prisma/client';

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

const demoCourses = [
  {
    slug: 'aws',
    title: 'AWS',
    description: 'Nền tảng AWS từ cơ bản đến triển khai ứng dụng thực tế.',
    priceAmount: '1200000',
  },
  {
    slug: 'nextjs',
    title: 'NextJS',
    description: 'Xây dựng ứng dụng web full-stack hiện đại với Next.js.',
    priceAmount: '900000',
  },
  {
    slug: 'nestjs',
    title: 'NestJS',
    description: 'Thiết kế backend có cấu trúc và khả năng mở rộng với NestJS.',
    priceAmount: '850000',
  },
  {
    slug: 'mysql',
    title: 'MySQL',
    description: 'Thiết kế, truy vấn và tối ưu cơ sở dữ liệu MySQL.',
    priceAmount: '700000',
  },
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

    const courses = await Promise.all(
      demoCourses.map((course) =>
        prisma.course.upsert({
          where: { slug: course.slug },
          update: { ...course, currency: 'VND', status: CourseStatus.ACTIVE },
          create: { ...course, currency: 'VND', status: CourseStatus.ACTIVE },
          select: { id: true, slug: true, title: true },
        }),
      ),
    );

    console.log(`Seeded ${users.length} demo users.`);
    console.log(`Seeded ${courses.length} demo courses.`);
    console.log(`Demo password: ${DEMO_PASSWORD}`);
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((error: unknown) => {
  console.error('Database seed failed', error);
  process.exitCode = 1;
});
