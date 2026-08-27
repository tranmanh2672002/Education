import {
  Body,
  Controller,
  Get,
  Headers,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Post,
  Req,
  UseGuards,
} from '@nestjs/common';
import type { RawBodyRequest } from '@nestjs/common';
import { ApiBearerAuth, ApiHeader, ApiTags } from '@nestjs/swagger';
import type { Request } from 'express';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { Roles } from '../common/decorators/roles.decorator';
import { RolesGuard } from '../common/guards/roles.guard';
import { Role } from '../generated/prisma/enums';
import type { SafeUser } from '../users/users.service';
import { FakeWebhookDto } from './dto/fake-webhook.dto';
import { PaymentsService } from './payments.service';

@ApiTags('payments')
@Controller()
export class PaymentsController {
  constructor(private readonly paymentsService: PaymentsService) {}

  @Post('courses/:courseId/checkout')
  @HttpCode(HttpStatus.ACCEPTED)
  @ApiBearerAuth()
  @ApiHeader({ name: 'Idempotency-Key', required: true })
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.USER)
  checkout(
    @CurrentUser() user: SafeUser,
    @Param('courseId', ParseUUIDPipe) courseId: string,
    @Headers('idempotency-key') idempotencyKey = '',
  ) {
    return this.paymentsService.checkout(user.id, courseId, idempotencyKey);
  }

  @Get('purchases')
  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.USER)
  listPurchases(@CurrentUser() user: SafeUser) {
    return this.paymentsService.listPurchases(user.id);
  }

  @Get('purchases/:id')
  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.USER)
  getPurchase(
    @CurrentUser() user: SafeUser,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.paymentsService.getPurchase(user.id, id);
  }

  @Get('users/me/courses')
  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.USER)
  listEnrollments(@CurrentUser() user: SafeUser) {
    return this.paymentsService.listEnrollments(user.id);
  }

  @Post('payments/fake/webhook')
  @HttpCode(HttpStatus.ACCEPTED)
  receiveFakeWebhook(
    @Req() request: RawBodyRequest<Request>,
    @Headers('x-payment-signature') signature: string = '',
    @Body() dto: FakeWebhookDto,
  ) {
    return this.paymentsService.receiveWebhook(
      request.rawBody ?? Buffer.from(JSON.stringify(dto)),
      signature,
      dto,
    );
  }

  @Post('payments/fake/:paymentAttemptId/simulate-success')
  @HttpCode(HttpStatus.ACCEPTED)
  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.USER)
  simulateSuccess(
    @CurrentUser() user: SafeUser,
    @Param('paymentAttemptId', ParseUUIDPipe) paymentAttemptId: string,
  ) {
    return this.paymentsService.simulateSuccess(user.id, paymentAttemptId);
  }
}
