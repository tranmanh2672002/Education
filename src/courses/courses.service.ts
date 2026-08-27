import {
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { CourseStatus } from '../generated/prisma/enums';
import { PrismaService } from '../prisma/prisma.service';
import { CreateCourseDto } from './dto/create-course.dto';
import { UpdateCourseDto } from './dto/update-course.dto';

@Injectable()
export class CoursesService {
  constructor(private readonly prisma: PrismaService) {}

  listActive() {
    return this.prisma.course.findMany({
      where: { status: CourseStatus.ACTIVE, deletedAt: null },
      orderBy: { createdAt: 'asc' },
    });
  }

  listForAdmin() {
    return this.prisma.course.findMany({ orderBy: { createdAt: 'desc' } });
  }

  async findActiveBySlug(slug: string) {
    const course = await this.prisma.course.findFirst({
      where: { slug, status: CourseStatus.ACTIVE, deletedAt: null },
    });
    if (!course) throw new NotFoundException('Course not found');
    return course;
  }

  create(dto: CreateCourseDto) {
    return this.prisma.course.create({
      data: {
        ...dto,
        slug: dto.slug.toLowerCase(),
        currency: dto.currency.toUpperCase(),
      },
    });
  }

  async update(id: string, dto: UpdateCourseDto) {
    const { version, ...data } = dto;
    const result = await this.prisma.course.updateMany({
      where: { id, version, deletedAt: null },
      data: {
        ...data,
        slug: data.slug?.toLowerCase(),
        currency: data.currency?.toUpperCase(),
        version: { increment: 1 },
      },
    });
    if (!result.count) {
      const exists = await this.prisma.course.findUnique({ where: { id } });
      if (!exists) throw new NotFoundException('Course not found');
      throw new ConflictException('Course was modified by another request');
    }
    return this.prisma.course.findUniqueOrThrow({ where: { id } });
  }

  async archive(id: string) {
    const course = await this.prisma.course.findUnique({ where: { id } });
    if (!course) throw new NotFoundException('Course not found');
    return this.prisma.course.update({
      where: { id },
      data: {
        status: CourseStatus.ARCHIVED,
        deletedAt: course.deletedAt ?? new Date(),
        version: { increment: 1 },
      },
    });
  }
}
