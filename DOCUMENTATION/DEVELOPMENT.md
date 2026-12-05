# Разработка и запуск

Требования: Node.js 22+, npm 11, Docker (для Postgres или всего стека).

## Весь стек в Docker

```bash
cp .env.example .env      # заполните значения, см. таблицу ниже
npm run docker:up         # docker compose up -d --build
```

Порядок запуска: `postgres` (healthcheck) → `migrate` (одноразовый: `prisma migrate deploy` + `db:setup`) → `api` (healthcheck `/health`) → `web`. Миграции больше не выполняются при каждом старте API. Контейнеры работают от пользователя `node`, Postgres и API слушают только `127.0.0.1`.

## Node на хосте, Postgres в Docker

```bash
cp .env.example .env                    # нужен для compose
cp apps/api/.env.example apps/api/.env  # пароли те же, что в .env
docker compose up -d postgres
npm install
npm run db:generate
npm run db:migrate                      # миграции + пароль роли vetsync_app
npm run dev
```

API слушает `API_PORT` (4000), web — 3000 и ходит в API через `/v1`. `GET /health` проверяет `SELECT 1` через Prisma. После изменения схемы перезапустите `npm run dev`.

## Переменные окружения

| Переменная | Где | Обязательна | Описание |
| --- | --- | --- | --- |
| `POSTGRES_PASSWORD` | compose | да | Пароль владельца БД `vetsync`. Используется только миграциями. |
| `APP_DB_PASSWORD` | compose, api | да | Пароль роли `vetsync_app` (от 16 символов). `db:setup` применяет его к роли; в миграциях пароля нет. |
| `DATABASE_URL` | api | да | Подключение API как `vetsync_app` (в compose собирается автоматически). |
| `DIRECT_URL` | api (миграции) | да | Подключение владельца для `prisma migrate deploy` и `db:setup`. |
| `SESSION_SECRET` | api | да | Ключ подписи cookie, от 32 случайных символов. Без него API не стартует. |
| `WEB_ORIGIN` | api, web | нет | Публичный адрес web (CORS и проверка `Origin`). Можно несколько через запятую для web-прокси. По умолчанию `http://localhost:3000`. |
| `COOKIE_SECURE` | api | нет | `Secure` cookie включены при `NODE_ENV=production`. `false` — только для интранета по HTTP. |
| `TRUST_PROXY` | api | нет | Какие прокси считать доверенными для `X-Forwarded-For`: число хопов, список адресов или `false`. По умолчанию loopback и частные сети. |
| `TRUSTED_PROXY_HOPS` | web | нет | Сколько reverse proxy перед web дописывают `X-Forwarded-For`. По умолчанию 1. |
| `API_PROXY_TARGET` | web | нет | Адрес API для прокси `/v1`. По умолчанию `http://localhost:4000`. |
| `API_PORT` | api | нет | Порт API, по умолчанию 4000. |

Генерация значений:

```bash
openssl rand -hex 24      # POSTGRES_PASSWORD, APP_DB_PASSWORD (URL-безопасные)
openssl rand -base64 48   # SESSION_SECRET
```

## Миграции

- `npm run db:migrate` = `prisma migrate deploy` + `node scripts/db-setup.js`.
- `npm run db:setup --workspace @vetsync/api` — только установить пароль `vetsync_app` из `APP_DB_PASSWORD` (например, после смены пароля).
- Миграция `20261205120000_free_version_security` удаляет подписки (колонки `plan`, `trialEndsAt`, счета-подписки, типы `ClinicPlan`, `InvoiceKind`, `PaymentProviderId`), переводит оплаты на способы `cash/card/transfer`, добавляет роль `admin`, таблицы `Session` и `AuditLog`, поля пациента (аллергии, чип, окрас, стерилизация), архивирование, убирает `app.bypass_rls` из политик RLS и сбрасывает пароль `vetsync_app`. Перед применением на рабочих данных сделайте `pg_dump`.

## Деплой в production

- Поставьте reverse proxy с TLS (nginx, Caddy) перед web; API и Postgres наружу не публикуйте. На сервере уберите проброс порта Postgres из compose.
- `NODE_ENV=production` (задан в образах) включает `Secure` cookie и HSTS.
- Задайте `WEB_ORIGIN` = публичный адрес. При одном reverse proxy значения по умолчанию `TRUST_PROXY` и `TRUSTED_PROXY_HOPS=1` подходят.
- Лимиты запросов хранятся в памяти одного процесса API. Для нескольких экземпляров нужен общий стор (Redis).
- Для обслуживания по всем клиникам создайте отдельную роль с `BYPASSRLS`; приложение такой возможности не имеет.
- Бэкапы: регулярный зашифрованный `pg_dump` и проверка восстановления.

## Проверки

```bash
npm run lint        # ESLint, 0 предупреждений
npm run typecheck
npm test            # API: Jest против Postgres из apps/api/.env, покрытие ≥ 99%; web: Vitest
npm run build
```

Тесты API ходят в реальную БД: перед первым запуском выполните `npm run db:migrate`. Если `SESSION_SECRET` не задан, тесты подставляют свой. CI (`.github/workflows/ci.yml`) поднимает Postgres и выполняет миграции, lint, typecheck, тесты, сборку и `npm audit --omit=dev --audit-level=high`.
