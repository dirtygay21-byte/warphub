# Server operations (Mini App only)

Two manual GitHub Actions workflows reach the production server over SSH. Each uses its own key, and the server
allows each key to run exactly one script (`command="…",restrict` in `/root/.ssh/authorized_keys`).

| Workflow | Server script (repo copy) | Installed as | Key secret |
|---|---|---|---|
| Server check (`.github/workflows/server-check.yml`) | `ops/server/warphub-check` — read-only | `/usr/local/bin/warphub-check` | `SERVER_SSH_KEY` |
| Deploy (`.github/workflows/deploy.yml`) | `ops/server/warphub-deploy` | `/usr/local/bin/warphub-deploy` | `DEPLOY_SSH_KEY` |

Shared secrets: `SERVER_HOST`, `SERVER_KNOWN_HOSTS` (pinned host key). Deploy also needs `CLIENT_ENV`
(the production client `.env`, must contain `VITE_EXECUTION_CONFIG=production`).
Output goes to the issues "Server check" and "Deploys".

## Production layout (verified 2026-10-23 with the server check)

- Backend: `/var/www/warphub.ru/server-new`, PM2 process `warphub-api` (`bun run src/index.ts`), Bun 1.3.14.
  `/var/www/warphub.ru/server` is an unused old copy.
- Roster data: `/var/www/warphub.ru/server-new/roster-data` (read per request; no restart needed for data).
- Mini App: `/var/www/warphub.ru/client/dist` (Nginx root of `warphub.ru`; `/api` → `127.0.0.1:4000`).
- Other projects on the same server are never touched.

## Daily database backup

`deploy.yml` also runs every day at 22:17 UTC with `mode=backup` (and by hand: Run workflow → mode `backup`):
`warphub-deploy backup` dumps the database (`pg_dump` in the postgres container, gzip) to `/root/warphub-backup/db/`,
keeps the newest 14 and refuses when free disk space is low. Dumps stay local unless the owner enables an independent mount. No dump is sent to GitHub.
A scheduled run posts to the "Deploys" issue only on failure; `warphub-check` shows the newest dumps.
After changing `ops/server/warphub-deploy` or `warphub-check`, the owner copies them to `/usr/local/bin/` on the server.

## Deploy workflow

Inputs: `mode` (`dry-run`, `apply`, `rollback`, `list`), `parts` (`data`, `client`, `backend` combinations),
`ref` (apply only for commits on `main`), `migrate` (needs `backend`; dumps the database first), `rollback_id`.

`warphub-deploy`:
1. accepts only the fixed command forms above; refuses if PM2's `warphub-api` does not run from `server-new`;
2. verifies the package (allowed paths only, SHA-256 of every file) and free disk space;
3. `dry-run`: lists what would change and stops;
4. `apply`: copies the parts it will replace to `/root/warphub-backup/deploy-<id>` (plus a database dump when
   migrating), installs only the chosen parts (backend: `src`, `drizzle`, `package.json`, `bun.lock`,
   `tsconfig.json`, `drizzle.config.ts`, `env.d.ts`; `.env` and `node_modules` stay), runs `bun install` only if
   `bun.lock` changed, migrations only if asked, restarts `warphub-api` only for backend changes;
5. health checks (`/health`, `/roster/access` = 401, `index.html`, data checksum); on failure it puts the backup back;
6. keeps the last 5 deploy backups.

`rollback <id>` restores the files saved by that deploy (a database dump is never restored automatically).

## CI и минуты GitHub (с 30.10.2026)

The repository is private, so GitHub Actions has a monthly free minute allowance; when it runs out, GitHub
refuses every job (CI and Deploy) with a "payments failed / spending limit" message until the monthly reset.
Each job is billed rounded up to a whole minute. To spend less:

| Workflow | Runs when | Jobs |
|---|---|---|
| `ci-client.yml` | PR changes `client/**` | type check, lint, build |
| `ci-backend.yml` | PR changes `backend/**` | unit tests + e2e (PostgreSQL) in one job |
| `ci-roster.yml` | PR changes `tools/roster-data/**`, `backend/roster-data/**`, `client/src/features/roster/**`, `client/src/apiUtils/**` | engine and data tests |
| `deploy.yml` | by hand | tests only for the parts deployed, client build, server deploy |

- CI runs on pull requests only (and by hand via "Run workflow"), not on pushes and merge commits.
- Sync PRs `main` → `roster-builder` skip CI: that code already passed.
- A workflow whose paths did not change does not start and costs nothing.
- Before pushing, run locally what is possible: `ops/check-local.sh` (backend unit tests, roster data tests,
  client type check and lint when `client/node_modules` exists).
- Group related small changes into one PR and one deploy.
- Adding an e2e test: append it to the "E2E tests" step of `ci-backend.yml`.

## Проверка резервирования перед выпуском

1. Сверить установленный обработчик с репозиторием. Обычная установка клиента и API не копирует серверные обработчики. Из корня проверенного исходного дерева на сервере установить их от имени владельца сервера. Сохранить прежние исполняемые файлы для отката. Использовать файлы с LF.

```bash
bash -n ops/server/warphub-deploy && bash -n ops/server/warphub-check
install -m 0750 ops/server/warphub-deploy /usr/local/bin/warphub-deploy
install -m 0750 ops/server/warphub-check /usr/local/bin/warphub-check
```

2. Выполнить Deploy с режимом `backup`. Признаки успеха — `helper: backup-v2` и `BACKUP OK`. При неоднозначном выборе PostgreSQL выполнение прерывается. Определить правильный контейнер до повтора.
3. Выполнить `verify-backup`. Проверяется свежесть до 24 ч, gzip и восстановление во временном PostgreSQL без внешней сети, портов и томов рабочей базы. Нужен запас диска и памяти. Проверка читает последнюю копию с подключённого независимого тома при включённом зеркалировании или локальный файл в остальных случаях, не отправляет сообщения, не заменяет рабочую базу. Ожидается `RESTORE VERIFIED` и время выполнения. Проверять статус также после очередного планового запуска через Server check.
4. Хранение 14 файлов на том же сервере не защищает от потери сервера. Для независимой копии подключить защищённое хранилище владельца с шифрованием и отдельной политикой хранения в `/mnt/warphub-db` (точка монтирования root, 0700, поддержка прав и времени изменения файлов). После настройки создать пустой файл `/root/warphub-backup/require-mirror`. Следующий backup сверит файлы побайтно. При потере монтирования локальный дамп сохранится и задание сообщит об ошибке. Проверочное восстановление читает независимую копию. Автоматическая ротация на 14 файлов действует только в локальной папке. Реквизиты и дампы в репозиторий и журнал Actions не помещать.
5. Для выпуска без замены каталога выбрать новый вариант `backend,client` с миграциями. Он применит миграцию 0040 до запуска нового API, затем установит клиент. Предыдущий клиент может использовать поле event. Для отката файлов оставить добавленные таблицы и колонки, автоматического отката БД нет. Проверить все четыре индекса, вход и сценарии игрока и администратора.
