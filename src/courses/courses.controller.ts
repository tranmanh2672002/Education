import { Controller, Get, Param } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { CoursesService } from './courses.service';

@ApiTags('courses')
@Controller('courses')
export class CoursesController {
  constructor(private readonly coursesService: CoursesService) {}

  @Get()
  list() {
    return this.coursesService.listActive();
  }

  @Get(':slug')
  get(@Param('slug') slug: string) {
    return this.coursesService.findActiveBySlug(slug);
  }
}
