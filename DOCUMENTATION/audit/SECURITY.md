# Аудит безопасности VetSync

Дата: 5 декабря 2026 · Ветка: `firstWaveDevelop` (коммит `41b8e7a`) · Аудитор: Grok Bot

Методика: ручное чтение всего кода API/web/миграций, поиск секретов по всей истории git (все ветки), `npm audit`, запуск API и web локально (Postgres 17) и ручные проверки уязвимостей через `curl` и `psql`. Всё, что помечено «Подтверждено», воспроизведено на запущенном приложении.

## Сводка

| Критичность | Кол-во |
| --- | --- |
| Critical | 2 |
| High | 5 |
| Medium | 7 |
| Low | 4 |

Реальных утёкших секретов (боевых ключей, токенов, паролей) в репозитории и истории git **не найдено**. В репозитории есть только dev-значения по умолчанию (`vetsync/vetsync`, `dev-only-change-me`) и тестовые строки. Опасны они тем, что используются по умолчанию в `docker-compose.yml`, который задуман и как self-hosted поставка для клиник.

## Что в порядке

- SQL-инъекции: весь сырой SQL написан через tagged-template `$queryRaw`/`$executeRaw` (параметризован). Остальное идёт через Prisma.
- XSS: React экранирует вывод, `dangerouslySetInnerHTML`/`innerHTML`/`eval` нет. Сохранённый payload `<img onerror>` выводится как текст.
- Пароли: scrypt со случайной солью и `timingSafeEqual`, при неизвестном email выполняется фиктивная проверка (нет утечки через время ответа: 34 мс против 32 мс).
- Cookie сессии: `HttpOnly`, `SameSite=Lax`, `Secure` в production.
- Мультиарендность: forced RLS на всех таблицах клиник, API ходит под не-суперпользователем `vetsync_app`, `tenantId` берётся из подписанной сессии, а не из запроса.
- Ограничение тела запроса: 100 КБ по умолчанию (запрос на 200 КБ получил 413).
- CORS: один origin с `credentials`.

## Находки

### S-01 · Critical · Бесплатный апгрейд тарифа любым сотрудником (Подтверждено)

- Файлы: `apps/api/src/clinic/clinic.service.ts:312-340` (`subscribe`), `:533-564` (`payInvoice`), `apps/api/src/clinic/adapters.ts:42-70`.
- Суть: адаптеры оплаты не обращаются к провайдеру и сразу возвращают `status: "paid"`. `POST /billing/subscription` создаёт счёт, тут же помечает его оплаченным и переводит клинику на `pro`. Проверено: пользователь с ролью `assistant` одним запросом `{"plan":"pro","provider":"stripe"}` перевёл клинику на Pro без оплаты. То же для `POST /invoices/:id/pay`: любой счёт помечается оплаченным без денег.
- Риск: прямая потеря выручки SaaS. Когда фискализация станет настоящей, это ещё и фискальные чеки на неоплаченные счета.
- Исправление: до появления реальной оплаты закрыть самостоятельную смену тарифа (feature flag). Счёт создаётся со статусом `pending` → редирект на checkout провайдера → статус `paid` только из webhook с проверкой подписи (LiqPay `signature`, Monobank `X-Sign` (ECDSA), Stripe `Stripe-Signature`) и идемпотентностью по `externalId`. Доступ только для `owner`.

### S-02 · Critical (при развёртывании с настройками по умолчанию) · Известный `SESSION_SECRET` позволяет подделать сессию

- Файлы: `docker-compose.yml:29`, `.env.example:5`, `apps/api/src/auth/session.ts:16-22`.
- Суть: в compose зашит `SESSION_SECRET: dev-only-change-me`, и API стартует с любым непустым секретом. Сессия — это HMAC-SHA256 над `{sub, tenantId, exp}`. Зная секрет, можно выпустить cookie для любого пользователя. `tenantId` к тому же отдаётся публичным эндпоинтом (S-09), остаётся узнать id пользователя (cuid).
- Риск: клиника, развернувшая self-hosted по README (`npm run docker:up`), получит инсталляцию с публично известным ключом подписи.
- Исправление: при старте падать, если секрет короче 32 байт или совпадает с известными значениями; в compose `SESSION_SECRET: ${SESSION_SECRET:?set SESSION_SECRET}`; в документации описать генерацию (`openssl rand -base64 48`); поддержать ротацию через список ключей (kid).

### S-03 · High · Нет ролевой авторизации на клинических эндпоинтах (Подтверждено)

- Файлы: `apps/api/src/clinic/clinic.controller.ts:7-155`. Проверка роли есть только в `staff.controller.ts:34,59`.
- Суть: любая роль (`assistant`) может менять тариф, оплачивать/аннулировать счета, фискализировать, отправлять рассылки, создавать медицинские записи и вакцинации.
- Исправление: декоратор `@Roles(...)` + `RolesGuard`, матрица прав (пример ниже), тесты на каждую пару «роль × эндпоинт».

| Действие | owner | veterinarian | assistant |
| --- | --- | --- | --- |
| Тариф, сотрудники, настройки | ✔ | — | — |
| Медзаписи, вакцинации, исследования (запись) | ✔ | ✔ | — (или черновик) |
| Счета: создать | ✔ | ✔ | ✔ |
| Счета: оплатить, аннулировать, фискализировать | ✔ | — | ✔ (касса), по настройке |
| Рассылки | ✔ | — | ✔ |
| Отчёты по выручке | ✔ | — | — |

### S-04 · High · Платный тариф никогда не истекает

- Файлы: `apps/api/src/clinic/clinic.service.ts:34-42` (`assertActive` проверяет только `plan === "trial"`), `:557-561`.
- Суть: после первой «оплаты» `trialEndsAt` сдвигается на 30 дней, но для `basic/pro` срок нигде не проверяется, так что доступ становится бессрочным.
- Исправление: поля `currentPeriodEnd`, `subscriptionStatus` (`active/past_due/canceled`), проверка в guard, плановая задача на продление/напоминание.

### S-05 · High · Нет защиты от перебора и злоупотреблений (Подтверждено)

- Файлы: `apps/api/src/auth/auth.controller.ts:12-31`, `apps/api/src/clinic/public.controller.ts:13-16`, `apps/web/src/app/v1/[...path]/route.ts:12-19`.
- Суть: 15 неверных логинов подряд получили 401 без задержки или блокировки. Регистрация и публичная запись тоже без лимитов. Прокси не передаёт `X-Forwarded-For`, поэтому API видит один IP (web-контейнер) и не может ограничивать по клиенту.
- Исправление: `@nestjs/throttler` (например 5/мин на логин по IP+email, 3/мин на публичную запись), прогрессивная блокировка аккаунта, `app.set('trust proxy', 1)` + передача `X-Forwarded-For`/`X-Real-IP` в прокси, Cloudflare Turnstile/hCaptcha на регистрации и публичной записи.

### S-06 · High · Захардкоженные пароли БД и открытый порт Postgres

- Файлы: `apps/api/prisma/migrations/20261011121000_app_role/migration.sql:5` (`CREATE ROLE vetsync_app ... PASSWORD 'vetsync'`), `docker-compose.yml:6` (`POSTGRES_PASSWORD: vetsync`), `docker-compose.yml:9` (`"5432:5432"` на все интерфейсы).
- Суть: `prisma migrate deploy` на проде создаст роль с паролем `vetsync`. Compose публикует Postgres наружу с паролем суперпользователя `vetsync`. На VPS (Hetzner) это прямой доступ ко всем данным всех клиник.
- Исправление: создавать роль вне миграций (init-скрипт с паролем из секрета) или `ALTER ROLE ... PASSWORD` из env при деплое; в compose `${POSTGRES_PASSWORD:?}`; порт убрать или привязать к `127.0.0.1:5432:5432`; отдельный `docker-compose.prod.yml`.

### S-07 · High · Уязвимые зависимости (`npm audit`: 2 critical, 8 high, 24 moderate)

| Пакет | Установлено | Проблема | Исправление |
| --- | --- | --- | --- |
| `next` (прямая) | 15.5.27 | Critical: RCE в Image Optimization через SVG (GHSA-2464-fhr4-w9xw), cross-client response injection (GHSA-pc58-hwjq-p385), DoS Server Actions, утечка HttpOnly cookie на Edge | `npm audit fix` (патч в линейке 15.5.x) |
| `@nestjs/platform-express` → `multer`, `body-parser` | 11.2.7 | High: DoS (GHSA-q7qp-rjg7-q26m, GHSA-27r3-jxmh-p828) | обновить до 11.2.12+ |
| `cross-spawn` (транзитивно, dev) | — | Critical: инъекция команд на Windows (разработка идёт на Windows) | `npm audit fix` |
| `prisma` → `@prisma/config` → `effect`, `deepmerge-ts` | 6.19.3 | High: ReDoS / stack exhaustion (инструменты CLI) | плановый переход на Prisma 7 |
| `postcss`, `fast-uri`, `qs`, `terser`, jest-цепочка | — | Moderate | `npm audit fix`, jest 30 |

Плюс подключить Dependabot или Renovate и `npm audit --audit-level=high` в CI.

### S-08 · Medium · Злоупотребление публичной записью (Подтверждено)

- Файлы: `apps/api/src/clinic/clinic.service.ts:467-500`.
- Суть: анонимный запрос создаёт клиента, пациента и визит. Нет капчи, лимитов, дедупликации по телефону и проверки рабочих часов и занятости. Запись работает даже для заблокированной (просроченной) клиники. В ответ отдаются полные внутренние объекты, включая `tenantId`. 3 запроса подряд дали 3 записи (201).
- Исправление: throttling + капча, ответ `{ appointmentId, start }` без внутренних полей, дедупликация клиента по нормализованному телефону, проверка `assertActive`, слотов и рабочих часов, статус `requested` с подтверждением клиникой.

### S-09 · Medium · Раскрытие внутренних идентификаторов

- Файлы: `apps/api/src/clinic/clinic.service.ts:456-465` (публичный ответ содержит `id` = tenantId и `plan`), `apps/api/src/clinic/text.ts:44-52` (slug содержит первые 8 символов tenantId), все ответы API возвращают `tenantId`.
- Исправление: публично отдавать только `name`, `slug`, публичные настройки; slug из случайного короткого id; DTO-маппинг ответов без служебных полей.

### S-10 · Medium · Обход RLS через пользовательскую GUC `app.bypass_rls` (Подтверждено)

- Файлы: `apps/api/prisma/migrations/20261011120000_init/migration.sql:39-57`, `20261011160000_clinic_modules/migration.sql:219-221`.
- Суть: политики пропускают строку при `current_setting('app.bypass_rls') = 'on'`. Пользовательские GUC может выставить любая сессия, включая `vetsync_app`. Проверено: `BEGIN; SET LOCAL app.bypass_rls='on'; SELECT count(*) FROM "Client";` под `vetsync_app` вернул строки трёх разных клиник. Так RLS перестаёт быть вторым рубежом защиты: любая будущая SQL-инъекция или ошибка в `$executeRawUnsafe` даст доступ ко всем арендаторам.
- Исправление: убрать ветку `bypass_rls` из политик. Для операторских задач завести отдельную роль `vetsync_ops` с атрибутом `BYPASSRLS` (или политику `TO vetsync_ops`). Добавить тест, что `vetsync_app` не видит чужих строк даже после `SET`.

### S-11 · Medium · Сессии нельзя отозвать (Подтверждено)

- Файлы: `apps/api/src/auth/session.ts:8,28-60`, `apps/api/src/auth/auth.controller.ts:33-38`.
- Суть: stateless-токен живёт 14 дней. Logout только очищает cookie, и старый токен после logout продолжает работать (проверено на `/auth/me`). Нет «выйти со всех устройств», нет инвалидации при смене пароля или роли.
- Исправление: таблица `Session` (id, userId, createdAt, lastSeenAt, revokedAt, ua/ip) или `User.tokenVersion` в claims; TTL 12–24 ч со скользящим продлением; ротация после логина.

### S-12 · Medium · Нет заголовков безопасности

- Файлы: `apps/api/src/main.ts:5-11`, `apps/web/next.config.ts`.
- Суть: ответы API и web не содержат CSP, HSTS, `X-Frame-Options`/`frame-ancestors`, `X-Content-Type-Options`, `Referrer-Policy`, `Permissions-Policy`, зато отдают `X-Powered-By: Express` и `X-Powered-By: Next.js`.
- Исправление: `helmet()` в API, `async headers()` + `poweredByHeader: false` в Next, CSP с nonce для App Router.

### S-13 · Medium · Слабый жизненный цикл аккаунтов

- Файлы: `apps/api/src/auth/auth.service.ts:25-33,39-65,92-97`, `apps/api/src/auth/staff.controller.ts:32-55`.
- Суть: email при регистрации не подтверждается. Он уникален глобально, поэтому можно занять чужой адрес. Нет сброса пароля и 2FA. Владелец сам задаёт пароли сотрудников, смена при первом входе не требуется. Политика паролей — только длина 8+, без проверки по утёкшим базам. Ответ `email_taken` позволяет перечислять зарегистрированные адреса.
- Исправление: подтверждение email, приглашения сотрудников по ссылке, сброс пароля с одноразовым токеном, TOTP 2FA (хотя бы для owner), проверка HIBP k-anonymity, нейтральные ответы при регистрации.

### S-14 · Medium · Защита персональных и медицинских данных

- Суть: нет журнала аудита (кто открыл или изменил медкарту, счёт), нет политики хранения и удаления, экспорта данных клиента, шифрования бэкапов и описанной процедуры резервного копирования. Медзаписи нельзя исправить с историей версий. Данные владельцев (ФИО, телефон, email) — персональные данные по Закону Украины «О защите персональных данных» (и GDPR для клиентов из ЕС).
- Исправление: таблица `AuditLog` (actor, action, entity, entityId, at, ip), append-only амендменты медзаписей, экспорт и удаление по запросу, шифрованные бэкапы `pg_dump` + проверка восстановления, политика конфиденциальности и согласие на публичной записи, TLS до БД в проде.

### S-15 · Low · CSRF только на SameSite=Lax (Подтверждено)

- Файлы: `apps/api/src/main.ts`, `apps/api/src/auth/session.ts:75-78`.
- Суть: API принимает `application/x-www-form-urlencoded` (создан клиент из формы `name=FormClient`). От межсайтового POST сейчас защищает только `SameSite=Lax`, а поддомены одного сайта считаются same-site.
- Исправление: принимать только `application/json` на изменяющих методах, проверять `Origin`/`Sec-Fetch-Site`, при необходимости double-submit токен.

### S-16 · Low · Docker-образы не укреплены

- Файлы: `Dockerfile:13-28`, `docker-compose.yml`.
- Суть: процессы работают от root. Runtime-образ копирует весь `/app` вместе с исходниками, devDependencies и кэшем сборки. `npx` в CMD. `prisma migrate deploy` выполняется при каждом старте каждой реплики. У api/web нет healthcheck, нет `restart:`, нет лимитов ресурсов. `web` ждёт только старта `api`, а не его готовности.
- Исправление: `USER node`, `npm prune --omit=dev` / `turbo prune`, Next `output: "standalone"`, отдельный одноразовый job для миграций, `HEALTHCHECK`, `restart: unless-stopped`, `read_only: true`, `cap_drop: [ALL]`.

### S-17 · Low · Прокси `/v1` без ограничений

- Файлы: `apps/web/src/app/v1/[...path]/route.ts:6-19`.
- Суть: прокси пересылает любой путь и все cookie браузера в API, не передаёт IP клиента и request id, не ограничивает размер тела.
- Исправление: allowlist префиксов, передавать только cookie сессии, `X-Forwarded-For`, `X-Request-Id`, таймаут `AbortSignal.timeout()`. Или убрать прокси и вынести API на поддомен с корректным CORS.

### S-18 · Low · Валидация ввода самописная

- Файлы: `apps/api/src/clinic/text.ts`, `apps/api/src/auth/auth.service.ts:19-33`.
- Суть: email и телефон клиента не проверяются и не нормализуются; `optionalInt` принимает строки; «не найдено» отдаётся как 400 (`not_found`), что мешает клиентам API и мониторингу.
- Исправление: общие схемы `zod` в `packages/shared` (одни и те же на web и API), `ZodValidationPipe`, `NotFoundException` → 404, единый формат ошибок.

### Загрузка файлов (не реализована)

Модуль диагностики сохраняет только имя файла (`fileName`). Когда появится настоящая загрузка: presigned URL в S3/MinIO, лимит размера, allowlist MIME с проверкой сигнатуры, антивирус (ClamAV), приватный bucket, ссылки с коротким TTL, ключи объектов без пользовательских имён.

## Поиск секретов

Проверены все 8 коммитов во всех ветках (`main`, `dev`, `prod`, `firstWaveDevelop`) по шаблонам: ключи Stripe/AWS/GitHub/Slack/Google, токены Telegram-ботов, приватные ключи PEM, строки подключения с паролями, `*_SECRET=`, `*_TOKEN=`, `PRIVATE_KEY=`. Найдены только dev-значения (`vetsync:vetsync`, `dev-only-change-me`) и тестовые (`stripe-test`, `liqpay-test`, `mono-test`, `password1`). Ротировать ничего не нужно, но dev-значения не должны попадать в боевые инсталляции (S-02, S-06).
