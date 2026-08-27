import { ApiProperty } from '@nestjs/swagger';
import { CourseStatus } from '../../generated/prisma/enums';
import {
  IsEnum,
  IsOptional,
  IsString,
  Length,
  Matches,
  MaxLength,
} from 'class-validator';

export class CreateCourseDto {
  @ApiProperty({ example: 'docker-kubernetes' })
  @Matches(/^[a-z0-9]+(?:-[a-z0-9]+)*$/)
  @Length(2, 100)
  slug!: string;

  @Length(2, 200)
  title!: string;

  @IsString()
  @MaxLength(5000)
  description!: string;

  @ApiProperty({ example: '900000', description: 'Integer minor units' })
  @Matches(/^\d{1,18}$/)
  priceAmount!: string;

  @IsOptional()
  @Matches(/^[A-Z]{3}$/)
  currency: string = 'VND';

  @IsOptional()
  @IsEnum(CourseStatus)
  status: CourseStatus = CourseStatus.DRAFT;
}
