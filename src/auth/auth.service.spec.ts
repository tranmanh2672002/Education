import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import * as argon2 from 'argon2';
import { Role } from '../generated/prisma/client';
import { UsersService } from '../users/users.service';
import { AuthService } from './auth.service';

describe('AuthService', () => {
  const user = {
    id: '8d38eb85-c93a-43a3-b1c9-0287b074af9e',
    email: 'learner@example.com',
    role: Role.USER,
    passwordHash: '',
    refreshTokenHash: null as string | null,
    createdAt: new Date(),
    updatedAt: new Date(),
  };
  const usersService = {
    create: jest.fn(),
    findByEmail: jest.fn(),
    findById: jest.fn(),
    setRefreshTokenHash: jest.fn(),
  };
  const jwtService = {
    signAsync: jest.fn(({ tokenType }: { tokenType: string }) =>
      Promise.resolve(`${tokenType}.signed.token`),
    ),
    verifyAsync: jest.fn(),
  };
  const values: Record<string, string | number> = {
    JWT_ACCESS_SECRET: 'a'.repeat(32),
    JWT_REFRESH_SECRET: 'r'.repeat(32),
    JWT_ACCESS_TTL_SECONDS: 900,
    JWT_REFRESH_TTL_SECONDS: 604800,
  };
  const config = { getOrThrow: jest.fn((key: string) => values[key]) };
  let service: AuthService;

  beforeEach(() => {
    jest.clearAllMocks();
    service = new AuthService(
      usersService as unknown as UsersService,
      jwtService as unknown as JwtService,
      config as unknown as ConfigService,
    );
  });

  it('normalizes email, hashes password and stores only a refresh token hash', async () => {
    usersService.create.mockImplementation(
      (email: string, passwordHash: string) =>
        Promise.resolve({ ...user, email, passwordHash }),
    );

    const result = await service.register({
      email: '  Learner@Example.com ',
      password: 'Learn@123456',
    });

    expect(result).toEqual({
      accessToken: 'access.signed.token',
      refreshToken: 'refresh.signed.token',
    });
    expect(usersService.create).toHaveBeenCalledWith(
      'learner@example.com',
      expect.not.stringContaining('Learn@123456'),
    );
    expect(usersService.setRefreshTokenHash).toHaveBeenCalledWith(
      user.id,
      expect.any(String),
    );
  });

  it('rejects an invalid password without revealing which credential failed', async () => {
    usersService.findByEmail.mockResolvedValue({
      ...user,
      passwordHash: await argon2.hash('Correct@123456'),
    });

    await expect(
      service.login({ email: user.email, password: 'Wrong@123456' }),
    ).rejects.toMatchObject({ message: 'Invalid email or password' });
  });
});
