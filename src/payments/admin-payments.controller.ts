import {
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Post,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { Roles } from '../common/decorators/roles.decorator';
import { RolesGuard } from '../common/guards/roles.guard';
import { Role } from '../generated/prisma/enums';
import { PaymentsService } from './payments.service';

@ApiTags('admin-payments')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(Role.ADMIN)
@Controller('admin/payments')
export class AdminPaymentsController {
  constructor(private readonly paymentsService: PaymentsService) {}

  @Get('failures')
  failures() {
    return this.paymentsService.adminListFailures();
  }

  @Post('reconcile')
  reconcile() {
    return this.paymentsService.reconcileStalePayments();
  }

  @Post('outbox/:id/replay')
  replayOutbox(@Param('id', ParseUUIDPipe) id: string) {
    return this.paymentsService.replayOutboxEvent(id);
  }
}
