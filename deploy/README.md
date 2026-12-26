# Развёртывание Workspace

Рабочий стек использует [compose.hp.yml](compose.hp.yml), PostgreSQL 17 и внешний Caddy в сети `edge`. Команды выполняются из корня репозитория в Bash. При обновлении существующего сервера сохраните имя Compose-проекта и его тома.

## 1. Конфигурация

При первом запуске создайте файл `deploy/.env` из [.env.example](../.env.example) с правами 600. Не перезаписывайте существующий файл. Для каждого секрета используйте отдельное случайное значение, например результат `openssl rand -hex 32`.

| Параметры | Назначение |
| --- | --- |
| WORKSPACE_TAG | Уникальный локальный тег собранного образа |
| DB_PASSWORD | Пароль PostgreSQL, безопасный для URL. Compose формирует DATABASE_URL |
| DOT_SESSION_SECRET | Подпись сессий и чтение старых подключений |
| WORKSPACE_CONNECTION_SECRET | Отдельный ключ шифрования подключений от 32 символов. Сохраните вместе с защищённой резервной копией |
| EDITOR_BOARD_PASSWORD, DOT_BOARD_PASSWORD | Разные пароли администратора и агента |
| WORKSPACE_MEDIA_SIGNING_SECRET, CRON_SECRET, INTERNAL_JOB_KEY | Подпись ссылок, доступ планировщика и служебные операции |
| TELEGRAM_BOT_TOKEN, TELEGRAM_WEBHOOK_SECRET | Доступ к Telegram и проверка внутренней доставки от poller |
| EDITOR_CHAT_ID, EDITOR_POSTS_TOPIC_ID, EDITOR_LEADS_TOPIC_ID | Группа и темы уведомлений |
| WORKSPACE_OWNER_TELEGRAM_IDS, TELEGRAM_LOGIN_CLIENT_ID, TELEGRAM_LOGIN_CLIENT_SECRET | Владельцы и вход через Telegram |
| MCP_AGENT_TOKENS | JSON с независимым токеном на агента. Инструкция в [MCP](../docs/dot-mcp.md) |
| DOT_NOTIFICATION_ENABLED, DOT_NOTIFICATION_SMTP_PASSWORD | Опциональный триггер Dot. Включайте значением 1 после настройки пароля приложения |

Проверьте PUBLIC_BASE_URL в Compose, DNS, сеть edge и [маршрут Caddy](Caddyfile.example). В файле HP есть привязки IP для Telegram, специфичные для этого сервера. На другой машине проверьте их необходимость. Для polling у бота должен быть отключён внешний webhook. Не запускайте второй poller с тем же токеном.

## 2. Сборка и запуск

```bash
export WORKSPACE_TAG="$(git rev-parse --short=12 HEAD)"
dc() { docker compose --env-file deploy/.env -p faberlab-workspace -f deploy/compose.hp.yml "$@"; }
docker build -t "faberlab-workspace:$WORKSPACE_TAG" .
dc config --services
dc up -d db
dc run --rm init
dc up -d web telegram-poller maintenance
dc ps
```

Запишите успешно проверенный тег в защищённый файл окружения для будущих сеансов. Вызов init на рабочей базе требует предварительной копии и проверки миграций. При переходе на очередь Dot нужны [ограничение статусов](../db/dot-handoff.sql) и [функция и индекс ссылок на медиа](../db/workspace.sql).

## 3. Проверка

Проверьте HTTPS, вход, открытие карточки, список постов, превью и фильтр лидов. Убедитесь, что maintenance становится healthy. Он проверяет ожидающие письма каждые 10 секунд, диспетчер событий примерно раз в минуту и полное восстановление раз в 15 минут. Интервалы увеличиваются на длительность работы.

```bash
dc ps
dc stats --no-stream
dc exec -T db psql -U workspace -c "SELECT status,count(*) FROM workspace_event_runs GROUP BY status"
dc exec -T db psql -U workspace -c "SELECT status,count(*) FROM dot_handoffs GROUP BY status"
```

## 4. Резервные копии и откат

Перед обновлением остановите запись на время согласованной копии. Сохраняйте дамп, том media и файл окружения в защищённом хранилище вне репозитория. Проверяйте восстановление на отдельной базе.

```bash
umask 077
backup="$(mktemp -d "$HOME/workspace-backup.XXXXXXXX")"
dc exec -T db pg_dump -U workspace -Fc workspace > "$backup/workspace.dump"
dc exec -T db pg_restore -l < "$backup/workspace.dump" > "$backup/contents.txt"
dc run --rm --no-deps -T web tar -C /data/media -cf - . > "$backup/media.tar"
cp deploy/.env deploy/compose.hp.yml "$backup/"
```

При откате верните совместимый Compose и прежний тег образа. Пересоздайте только сервисы приложения. Не удаляйте тома. Старые версии без поддержки шифрования v2 не смогут читать новые подключения. Для них сначала нужна обратная миграция ключей. Восстановление всей БД откатит также изменения пользователей после создания копии.
