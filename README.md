# NestJS + Prisma + PostgreSQL starter

Base học tập theo hướng có thể phát triển thành dự án thật, dùng NestJS 11, Prisma 7 và PostgreSQL.

## Có sẵn

- Đăng ký, đăng nhập, refresh token rotation và logout.
- Access/refresh token dùng secret và TTL riêng; refresh token chỉ được lưu dưới dạng Argon2 hash.
- JWT Passport Guard bảo vệ route và decorator `@CurrentUser()`.
- DTO validation toàn cục, loại field thừa và trả lỗi thống nhất.
- Prisma 7 PostgreSQL driver adapter, migration đầu tiên và graceful shutdown.
- Rate limit, Helmet, CORS, request ID, health check và Swagger.
- Dockerfile multi-stage, Docker Compose cho API + PostgreSQL và unit test auth.

> Trong NestJS, kiểm tra quyền truy cập nên đặt ở **Guard**, không đặt trong middleware. Middleware của base này tạo request ID để trace request; `JwtAuthGuard` chịu trách nhiệm xác thực token.

## Chạy development hoàn toàn bằng Docker

Yêu cầu duy nhất là Docker. Lần đầu Docker sẽ build development image; các lần sau dùng lại image đó.

```bash
docker compose up -d
```

Compose sẽ chờ PostgreSQL healthy rồi khởi động NestJS watch mode. Source được bind mount vào container nên sửa file trong `src/` sẽ tự reload, không cần rebuild.

```bash
docker compose logs -f api
docker compose ps
```

Mở Swagger tại <http://localhost:3000/docs>. Health check ở `GET /api/v1/health`.

Chỉ cần rebuild khi đổi dependency, `package-lock.json` hoặc Dockerfile:

```bash
docker compose up -d --build
```

Các secret mặc định trong Compose chỉ dành cho development. Nếu có file `.env`, Docker Compose sẽ tự dùng giá trị trong file đó thay cho mặc định.

Migration và seed không nằm trong lifecycle của `docker compose up`. Chạy chủ động trong API container khi cần:

```bash
docker compose exec api npm run prisma:deploy
docker compose exec api npm run prisma:seed
```

Với database mới, chạy migration một lần sau khi stack khởi động. Khi có migration mới, chạy lại cùng lệnh; `prisma migrate deploy` chỉ áp dụng migration còn pending.

## Chạy kiểu production image

Production stage là image bất biến, không có bind mount và không tự chạy migration trong API process:

```bash
docker build --target runner -t nestjs-prisma-starter:local .
```

Khi deploy, pipeline chạy `npm run prisma:deploy` như một release job trước khi rollout API image.

## Auth flow

```text
POST /api/v1/auth/register
POST /api/v1/auth/login
POST /api/v1/auth/refresh
POST /api/v1/auth/logout       Authorization: Bearer <accessToken>
GET  /api/v1/users/me          Authorization: Bearer <accessToken>
```

Ví dụ đăng ký:

```bash
curl -X POST http://localhost:3000/api/v1/auth/register \
  -H 'content-type: application/json' \
  -d '{"email":"learner@example.com","password":"Learn@123456"}'
```

Base hiện dùng một refresh-token hash trên mỗi user, phù hợp demo và mô hình một session. Khi làm multi-device, bước tiếp theo nên tách bảng `Session` (token family, device, IP, expiry, revokedAt) để quản lý từng thiết bị.

## Lệnh chính

```bash
npm run build
npm test
npm run test:e2e
npm run lint
npm run prisma:migrate -- --name <migration-name>
npm run prisma:studio
```

## Cấu trúc

```text
src/
├── auth/       # token flow, DTO, strategy và guard
├── users/      # truy cập user và /users/me
├── prisma/     # Prisma lifecycle service
├── health/     # database readiness
├── common/     # exception filter và middleware
└── config/     # kiểm tra biến môi trường khi boot
prisma/
├── schema.prisma
└── migrations/
```

Trước khi deploy, thay toàn bộ secret mẫu bằng chuỗi ngẫu nhiên mạnh, cấu hình CORS đúng domain, dùng secret manager, TLS, connection pooling và bổ sung integration/e2e test với database riêng.
