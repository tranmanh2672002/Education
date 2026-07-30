import { ApiProperty } from '@nestjs/swagger';
import { IsEmail, IsString } from 'class-validator';

export class LoginDto {
  @ApiProperty({ example: 'user01@example.com' })
  @IsEmail()
  email!: string;

  @ApiProperty({ example: 'Demo@123456' })
  @IsString()
  password!: string;
}
