# VetSync

Бесплатное рабочее место ветеринарной клиники: клиенты и пациенты, медкарта, прививки, расписание, склад, счета владельцам животных, отчёты и онлайн-запись. Подписок, тарифов и пробного периода нет — все функции доступны каждой клинике.

Монорепозиторий (Turborepo, npm workspaces):

- `apps/api` — NestJS + Prisma + PostgreSQL (RLS по клиникам)
- `apps/web` — Next.js App Router, интерфейс на украинском и английском
- `packages/shared` — типы, роли и права, общие для API и web

## Быстрый старт (Docker)

```bash
cp .env.example .env
# заполните POSTGRES_PASSWORD, APP_DB_PASSWORD, SESSION_SECRET:
#   openssl rand -hex 24      # пароли БД
#   openssl rand -base64 48   # SESSION_SECRET
npm run docker:up
```

Compose не стартует без этих трёх значений. Сервис `migrate` применяет миграции и задаёт пароль роли `vetsync_app`, после чего запускаются API и web.

- Web: http://localhost:3000 (перенаправляет на `/uk`)
- API: http://127.0.0.1:4000/health (только с этой машины)
- Онлайн-запись клиники: `/uk/book/{slug}` (ссылка есть на главной рабочего места)

## Локальная разработка без Docker для Node

См. [`DOCUMENTATION/DEVELOPMENT.md`](DOCUMENTATION/DEVELOPMENT.md).

## Проверки

```bash
npm run lint
npm run typecheck
npm test        # API (Jest, нужна БД, покрытие ≥ 99%) и web (Vitest)
npm run build
```

## Документация

- [`DOCUMENTATION/ARCHITECTURE.md`](DOCUMENTATION/ARCHITECTURE.md) — устройство, роли, безопасность
- [`DOCUMENTATION/DEVELOPMENT.md`](DOCUMENTATION/DEVELOPMENT.md) — запуск, переменные окружения, миграции, деплой
- [`DOCUMENTATION/audit/FIX_PLAN.md`](DOCUMENTATION/audit/FIX_PLAN.md) — план исправлений по аудиту декабря 2026 и их статус
