<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

## Журнал раскладов для агентов

Общие правила проекта и принятые решения — в `CLAUDE.md`, запуск и настройка — в `README.md`. Этот раздел — о том, где читать журнал раскладов, чего в нём нет и как с ним безопасно работать.

### Два журнала

- **Локальная разработка (`npm run dev`)** — `logs/readings.jsonl`: полный журнал для сравнения моделей, включая вопрос, карты и текст ответа. Файл в `.gitignore`, на хостинг не попадает. Не считать его боевой статистикой и не публиковать его содержимое.
- **Боевой сайт (production)** — приватный S3 Timeweb: бакет `nezhnoetaro-readings-log`, endpoint `https://s3.twcstorage.ru`, регион `ru-1`. Запись идёт только при `NODE_ENV=production` на каждый расклад: успешный, запасную модель, демо, лимит частоты, обрыв, отказ или ошибку. В записи **только технические данные** — без вопроса, карт, текста ответа, IP и других данных посетителя. Записи переживают деплой и перезапуск приложения.

### Как читать боевой журнал

Из корня репозитория:

```bash
npm run readings:prod                           # последние 50 записей
npm run readings:prod -- --limit 20             # последние 20
npm run readings:prod -- --date 2026-12-18      # за конкретный день
npm run readings:prod -- --since 2026-12-18     # начиная с даты
npm run readings:prod -- --outcome error,demo   # только нужные итоги
npm run readings:prod -- --limit 0              # все найденные записи
```

- Скрипт `scripts/prod-readings.mjs` печатает по одной JSON-записи на строку, от старых к новым. Для машинного разбора используйте `npm run -s readings:prod -- ...`, чтобы npm не добавлял свои строки в stdout.
- Ключи `READINGS_S3_ENDPOINT`, `READINGS_S3_REGION`, `READINGS_S3_BUCKET`, `READINGS_S3_ACCESS_KEY`, `READINGS_S3_SECRET_KEY` берутся из переменных окружения, а если их там нет — из локальных `variables.env` и `.env.local` (оба в `.gitignore`).
- **Никогда не выводите значения ключей S3** в ответах, логах и коммитах и не просите прислать их в чат. Если доступа нет — скажите владелице, что переменные `READINGS_S3_*` не настроены или не читаются. Не ищите секреты в других местах.
- Если журнал пуст: возможно, приложение ещё не перезапущено с переменными S3 в панели Timeweb или раскладов ещё не было. Пустой журнал — не обязательно ошибка.

### Формат записи

Ключ объекта: `readings/ГГГГ-ММ-ДД/ЧЧ-ММ-СС-МССZ-<id>.json` (UTC). Одна запись — один JSON-объект, версия формата — `v: 1`.

| Поле | Что означает |
|---|---|
| `id` | случайный ID расклада |
| `at` | время приёма запроса, ISO UTC |
| `spread` | вид расклада (`one`, `three`, `celtic`) — без карт и вопроса |
| `mode` | `ai` — ИИ, `demo` — демо-режим, `limited` — сработал лимит частоты |
| `outcome` | итог расклада (см. ниже) |
| `paid` | был ли расклад оплачен |
| `testAccess` | открыт ли по тестовой ссылке/коду доступа |
| `durationMs` | сколько шло обслуживание от приёма запроса до конца потока, мс |
| `prompt` | 8-символьный SHA-256 отпечаток системной инструкции (не содержит пользовательских данных) |
| `attempts` | попытки моделей по порядку: `slot`, `provider`, `host`, `model`, `ok`, `why`, тайминги (`firstThoughtMs`, `firstTextMs`, `totalMs`), токены `usage` (`input`, `output`, `reasoning`), при наличии `servedModel`, `effort`, `effortRejected`, техническая цепочка `error` |
| `error` | непредвиденная ошибка сервера (если была) |

Итоги `outcome`:

- `ai` — ответила основная модель;
- `backup` — ответила запасная модель (цепочка попыток видна в `attempts`);
- `interrupted` — модель начала писать и оборвалась, посетитель увидел часть ответа, запасная не подключалась;
- `demo` — показана базовая трактовка (демо-режим, отказ/сбой моделей или они не дали ответа);
- `limited` — базовая трактовка из-за лимита `READINGS_PER_HOUR`;
- `aborted` — посетитель закрыл страницу/отменил ожидание, не дождавшись конца;
- `error` — непредвиденная ошибка сервера.

Причины сбоев (`why`, `error`) обрезаются до 500 символов при записи. `aborted` — уход посетителя, а не сбой модели; для анализа качества ответов смотрите `attempts[].ok`, `outcome=demo` и `outcome=interrupted`.

### Правила для агента

- Боевой журнал — **только чтение**. Не изменяйте и не удаляйте объекты в бакете без явного разрешения владелицы.
- Не добавляйте в журнал пользовательские данные (вопрос, карты, ответ, IP, идентификаторы посетителя) и не пытайтесь восстановить их по техданным.
- Не запускайте локальную разработку и тесты с боевыми ключами: `appendTechLog` по умолчанию пишет только при `NODE_ENV=production`. Для проверки записи используйте уникальный тестовый ID и обязательно удаляйте тестовый объект после проверки.
- При изменении схемы или набора исходов обновляйте `src/lib/ai/reading-tech-log.ts`, логирование в `src/app/api/reading/route.ts`, тесты `tests/ai/reading-tech-log.test.ts`, `README.md` и этот раздел. При несовместимом изменении формата увеличивайте `v`.
- `variables.env` — локальная копия переменных приложения Timeweb. Его изменение не меняет боевой сайт: переменные `READINGS_S3_*` должны быть добавлены в панели Timeweb, после чего приложение нужно перезапустить. Не меняйте прод-настройки и не перезапускайте приложение без разрешения владелицы.
