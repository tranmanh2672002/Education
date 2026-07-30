import { createParamDecorator, ExecutionContext } from '@nestjs/common';
import { SafeUser } from '../../users/users.service';

export const CurrentUser = createParamDecorator(
  (_data: unknown, context: ExecutionContext): SafeUser =>
    context.switchToHttp().getRequest<{ user: SafeUser }>().user,
);
