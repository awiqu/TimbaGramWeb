# Инструкции для агентов TimbaGramWeb

Действуют во всём репозитории. Учитывай вложенные `AGENTS.md` и явные указания пользователя. До правок проверь `git status`, исходники, конфигурацию и команды. Сохраняй чужие изменения.

## 1. Поддержание AGENTS.md

В каждой задаче сверяй `AGENTS.md` с результатом. В той же правке обновляй существенные сведения об архитектуре, путях, API, БД, окружении, зависимостях, командах, проверках, сборке, деплое и сценариях. Для нового модуля укажи назначение, точку входа, связи и проверку. Для миграции опиши изменение модели или правила. История продукта — `docs/changelog.md` и Git.

Источники истины — манифесты workspace, конфигурация, `.env.example`, Docker/Compose и workflow. Перед завершением проверь ссылки, команды и diff. В отчёте укажи правку `AGENTS.md` или проверку его актуальности. Храни секреты, временные пути и непроверенные результаты вне документа.

## 2. Стек и карта проекта

Среда приложения и Docker — **Node.js 24**, npm, TypeScript, ESM. Workspaces `shared`, `server`, `client`, `docs`, `panel` используют корневой lockfile.

| Путь | Назначение |
| --- | --- |
| `shared/src/index.ts` | Публичные экспорты DTO, Zod-схем и констант `@timba/shared`. Пакет экспортирует TS напрямую |
| `server/src/index.ts`, `server/src/app.ts` | HTTP, Socket.IO, фоновые задачи. `buildApp` регистрирует маршруты, плагины, статику и SPA fallback |
| `server/src/routes/`, `server/src/services/`, `server/src/db.ts` | Fastify 5, предметная логика, SQLite через `better-sqlite3` и миграции |
| `server/src/auth.ts`, `server/src/permissions.ts`, `server/src/adminRoles.ts` | Аутентификация, права чатов и гранулярные права администраторов |
| `server/src/serialize.ts`, `server/src/profile.ts` | DTO и представления профилей |
| `server/src/socket.ts`, `server/src/realtime.ts` | Socket.IO 4. Звонки в `server/src/calls.ts` и `server/src/groupCalls.ts` |
| `server/src/bots/`, `server/src/routes/botapi.ts`, `server/src/bank/` | Боты, обновления, вебхуки, балансы, казино и PvP |
| `client/src/main.tsx`, `client/src/App.tsx`, `client/src/pages/` | React 19, React Router 7, Vite 6 |
| `client/src/store/index.ts`, `client/src/lib/` | Zustand 5, API, сокеты и браузерные интеграции |
| `client/src/components/`, `client/src/components/games/`, `client/src/blooms/` | UI, игры в мессенджере и отдельная игра Blooms |
| `client/src/styles/`, `client/public/sw.js` | Стили «Север», service worker. Изменения SW требуют проверки обновления и кэша |
| `docs/`, `docs/.vitepress/config.ts` | VitePress, руководства, Bot API, changelog, навигация и параметры сборки |
| `panel/src/`, `panel/public/` | Node HTTP на TypeScript, статический UI, GitHub и операции деплоя |
| `timbabot/timbabot/`, `timbabot/tests/`, `timbabot/examples/` | SDK Bot API на Python >= 3.8 с requests, pytest и примерами |
| `scripts/` | Smoke-проверки, упаковка SDK, предсжатие, вспомогательные команды |
| `Dockerfile`, `docker-compose.yml`, `Caddyfile`, `.github/workflows/docker.yml` | Образ, Compose, маршрутизация, уведомление панели и ручной деплой |
| `README.md`, `.env.example` | Эксплуатация и настройки |

## 3. Запуск и проверки

Команды выполняются из корня. `npm ci` устанавливает по lockfile. Обновляй зависимости через npm. Нативная сборка better-sqlite3/Sharp может требовать Python, make и C++, доступные в Docker.

- `npm run dev` запускает API на 3000 и Vite на 5173. Vite проксирует `/api` и `/socket.io` с WebSocket. `API_URL` задаёт цель dev-прокси, `VITE_API_URL` — API клиентской сборки. `HOST` и `PORT` управляют сервером. `node scripts/dev.mjs` удаляет унаследованный `PORT`.
- Сервер читает корневой `.env`, затем пробует `server/pupsobank.env`. Окружение в приоритете. Используй `.env.example` для новой локальной конфигурации и сохраняй существующий `.env`.
- `npm run docs:dev` запускает справку, `npm run panel` — панель на 4000.
- `npm run build` собирает клиент, справку и SDK. `npm start` запускает сервер через tsx с готовой статикой.
- `npm run typecheck` проверяет server, client и panel. Для одного workspace добавь `-w server`, `-w client` или `-w panel`. `npm test` запускает серверный Vitest. Пример одного набора: `npm run test -w server -- test/contacts.test.ts`.
- `npm run build -w client` собирает Vite. `npm run build -w docs` собирает VitePress и wheel. Docker build явно выполняет `npm run typecheck && npm test && npm run build` и удаляет dev-зависимости.

Выбирай проверки по изменению.

- Markdown и инструкции — diff, существование путей, корректность команд.
- Сервер — typecheck и затронутые Vitest-тесты, для общей логики полный набор. Shared-контракты — typecheck потребителей и соответствующие серверные тесты.
- UI — typecheck клиента, Vite build и проверка сценария в браузере. VitePress — сборка docs, при изменении общего выходного дерева полный build.
- Панель — typecheck, тесты или smoke затронутых HTTP/UI-сценариев с подменой внешних операций.
- SDK — в отдельном venv `python -m pip install -e './timbabot[test]'`, затем `python -m pytest timbabot/tests`. При изменении упаковки собери docs/wheel.

## 4. Сервер, данные и безопасность

- Разделяй HTTP, логику, сериализацию и инфраструктуру. Регистрируй маршруты в `buildApp`. Экспортируй общие DTO и Zod-схемы из shared. При изменении DTO проверь сериализацию, API/store, Socket.IO, фикстуры и документацию.
- Валидируй вход в runtime. Используй `server/src/errors.ts` и оболочку `{ error, message, ...extra }`. У Bot API свой формат.
- На сервере проверяй аутентификацию, членство и гранулярные права. Учитывай приватность, realtime, счётчики и push. Получение сообщения, списки, поиск, реакции и ИИ исключают скрытые и истёкшие сообщения до физического удаления.
- Используй параметризованный SQL, существующие банковские операции и транзакции для связанных записей и балансов. Фоновые задачи останавливай через lifecycle приложения, включая `onClose` в тестах.
- `DATA_DIR` по умолчанию `data/` с `timbagram.db` и `uploads/`. SQLite использует WAL, foreign keys и `user_version`. Добавляй миграции в конец `migrations` в `server/src/db.ts`. Сохраняй применённые миграции и учитывай инициализацию после цикла. Проверяй чистую и обновляемую БД, пример — `server/test/contactsMigration.test.ts`. Используй `:memory:` или временные каталоги. Разделяй prod и dev данные.
- `server/src/crypt.ts` шифрует сообщения на диске AES-256-GCM. Сохраняй `encryptText` и расшифровку. `MESSAGE_KEY` или `message.key` нужен для чтения старых данных и резервного восстановления. Проверка — `server/test/encryption.test.ts`.
- Приватность `contacts` определяется контактами владельца профиля, `exceptions` задаёт allow/deny по полю. Блокировка и deny приоритетнее allow. Используй `privacyAllows` и `userDTOFor`, персонализируй presence и обновления профиля. DTO без viewer консервативна. Preview принимает `viewer`.

### Сообщения, Premium и 2FA

- v32 добавила гранулярных администраторов. v33 добавила `users.email_2fa`, `drafts`, `saved_meta`, `trusted_browsers`, `login_challenges` и `ai_usage`. Черновики и заметки используют ключ сообщений. Поле `note` расшифровывается явно, `text` — обёрткой БД.
- `server/src/routes/enhancements.ts` обслуживает `GET|PUT /api/me/drafts` с revision и конфликтом, `GET|PUT /api/messages/:id/saved-meta` для своего Избранного, `/api/chats/:id/saved-tags` и NDJSON `/api/ai/edit`. Premium нужен для записи аннотаций и вызова ИИ. Чтение сохранённых аннотаций доступно после окончания подписки.
- Черновики в `client/src/lib/drafts.ts` и store используют scoped localStorage, отложенную запись, `draft:update` и сверку после reconnect/focus и по таймеру. Сохраняй конфликтную копию. Синхронизируется ответ, вложения локальны. Старые ключи мигрируют в доступные чаты.
- Расширенный поиск в `server/src/services/messages.ts` просматривает до 5000 строк на запрос и отдаёт `nextBefore`/`incomplete` без открытого полнотекстового индекса. Ищет сообщения, комментарии, имена файлов, готовые транскрипции и личные заметки, поддерживает `from/since/until/kind/tag`. Продолжай пагинацию даже при пустой порции с `hasMore`.
- `server/src/twoFactor.ts` и auth routes проводят вход по паролю, challenge и почтовому коду. `login_2fa` и `manage_2fa` раздельны, срок 10 минут, пять попыток. Создавай сеанс после успешной второй проверки. Trust-cookie HttpOnly хранит случайный секрет, БД — SHA-256, срок 30 дней. Публичный `tg_device` не подтверждает доверие. Пароль, сброс пароля, завершение остальных сеансов и настройка 2FA сбрасывают доверие. Смене почты с активной 2FA предшествует отключение кодом на старую почту.
- В `BindEmailGate` «Отложить» доступно на обоих шагах до повторного монтирования. Привязка доступна в настройках профиля.

### ИИ и транскрипция

- `server/src/gigachat.ts` обслуживает поддержку (JSON), редактор и суммаризацию (SSE с поддержкой полного JSON). Модель `GigaChat`, `GC_API` или `GIGACHAT_KEY`, OAuth/TLS и кэш токена. Ключ остаётся на сервере. Различай ошибки авторизации и лимита, логируй только HTTP-статус отказа. Reasoning не выводится. У NDJSON-маршрута отключено compression для доставки потока.
- Лимит — `MAX_AI_TEXT_LENGTH` (2000 символов) для ввода и результата, 100 запросов на пользователя в сутки UTC, один активный запрос на пользователя. `AI_MAX_CONCURRENT` (1–64, по умолчанию 8) ограничивает общую параллельность редактора и суммаризации до резервирования квоты. Ошибки, обрывы и отмена возвращают квоту. Таймаут запроса 120 с, бездействия GigaChat 30 с.
- ИИ-редактор запускается кнопкой «Обработать». Смена параметров отменяет запрос. Стили `business/friendly/concise/polite`, по умолчанию business. Результат можно править и копировать. Суммаризация принимает `messageId`, проверяет доступ через `getMessage` и использует ту же квоту. `SummaryText` доступна от 500 символов или четырёх строк и сбрасывается при правке оригинала.
- `server/src/services/aiStream.ts` ограничивает ответ 1 МБ, проверяет завершение и непустой результат, обрабатывает многострочный SSE и UTF-8, закрывает reader. `streamEdit` в клиентском API завершает чтение по `done` и ограничивает результат.
- Транскрипция использует `TRANSCRIBE_*` и `server/src/services/openAiUrl.ts`. Допустим API root или полный URL `/audio/transcriptions`, путь и query сохраняются.
- Проверки — `server/test/enhancements.test.ts`, `server/test/aiStream.test.ts`, `server/test/openAiUrl.test.ts`. `node --import tsx scripts/messaging-tools-smoke.mjs` запускает Vite на 5179, временную SQLite и реальный API с подменой внешней почты и ИИ. Нужны Playwright и Chromium. Настройки `PLAYWRIGHT_MODULE`, `CHROMIUM_PATH`, `SMOKE_OUTPUT` опциональны.

### ТК-реакции

- v34 создаёт `message_coin_reactions` с уникальным `(user_id, request_id)`. `GET|POST /api/messages/:id/coin-reactions` работает только для постов каналов, POST принимает `{amount: 1..1000000, requestId: UUID}`. Повтор подтверждённой операции возвращает текущий результат без списания, смена суммы или поста с тем же UUID возвращает 409. Балансы, история и квитанция меняются одной транзакцией. Удаление сообщения очищает реакции без возврата. Старые платежи вне каналов остаются в истории.
- ТК получает текущий владелец канала, включая посты других администраторов. Проверяй доступ к посту, членство, настройки реакций, блокировки, банк, автора и получателя. Рейтинг до 20 участников. История плательщика показывает название или публичное имя канала. Баланс −1 означает бесконечный.
- `server/src/services/coinReactionData.ts` определяет область и суммы для `MessageDTO.coinReactions`. `server/src/services/coinReactions.ts` проверяет доступ и проводит платёж. `EV.coinReactions` передаёт публичные суммы без баланса. `client/src/lib/coinReactions.ts` объединяет API и realtime, сохраняя персональные суммы и итоги, в том числе у поста над напрямую открытыми комментариями.
- `client/src/components/CoinReactions.tsx` показывает серое «0 ТК», затем золотистый счётчик. Первый платёж требует подтверждения. Быстрая отправка 1 ТК включается на аккаунт. Удержание, контекстное меню и ArrowDown открывают сумму и рейтинг. При сетевом сбое или временном лимите повтор использует UUID из sessionStorage.
- Проверки — `server/test/coinReactions.test.ts`, `server/test/coinReactionsMigration.test.ts` и `scripts/coin-reactions-smoke.mjs` с фикстурным API.

### Опросы и скрепка

- v36 хранит разрешение добавлять варианты, менять голос, перемешивать варианты и несколько правильных ответов. Старые викторины используют `correct_option`. `POST /api/chats/:id/polls` принимает относительный `closePeriod` или абсолютный `closeAt` в миллисекундах. Новый вариант добавляется через `POST /api/messages/:id/poll/options`, общий максимум 10. Индексы голосов сохраняются при добавлении.
- `server/src/services/polls.ts` проверяет видимость сообщения, членство, разрешения и срок. В каналах опросы анонимны. Викторина раскрывает ответы проголосовавшему и всем после закрытия. Клиент в `Poll.tsx` сортирует индексы по ключу пользователя и опроса, сохраняя порядок при повторном открытии и обновлении. Bot API принимает один правильный вариант для `sendPoll`.
- `client/src/components/AttachmentSheet.tsx` открывает мобильную галерею и горизонтальные вкладки, форма опроса остаётся внутри панели. Галерея показывает файлы после системного выбора, освобождает ссылки на превью и передаёт выбранное в очередь Composer. Компьютер сохраняет контекстное меню. «Коины» объединяют доступные перевод и сбор на мобильном.

### Подарки

- v35 добавляет версии выпусков, счётчики тиражей и номеров, инвентарь, коллекции, лоты, доставку и квитанции. Миграция в `server/src/gifts/migration.ts` поставляет шесть черновиков. Графика в `client/public/gifts/`, загруженные WebP хранятся в SQLite по хешу. При замене уже опубликованной графики используй новый путь для сохранения вида старых экземпляров. Канал владеет подарками через свою витрину. Триггер SQLite снимает его лоты при смене владельца.
- `server/src/routes/gifts.ts` регистрирует каталог, витрины, рынок, публичную карточку, `POST /api/gifts/operations` и админку с правом `gifts`. Контракты в `shared/src/gifts.ts`. Режимы сделок `off/test/all` хранятся в БД. В тестовом режиме отправитель, получатель и продавец должны входить в группу. Остановка сделок сохраняет чтение инвентаря, истории, управление витриной и снятие своих лотов.
- `server/src/gifts/service.ts` проводит платежи, тираж, доставку и запись квитанции в одной транзакции. `requestId` уникален в пределах пользователя, повтор сверяется по параметрам и возвращает исходную квитанцию. Версия выпуска и ревизия лота сверяются при подтверждении цены. У купленного экземпляра неизменна версия условий. Обмен доступен до истечения семи суток, выплата 80% цены без предоплаты. Комиссия лота 5%. Обе суммы округляются вниз. Списания и зачисления требуют активного конечного баланса.
- Детали доставки читают покупатель и конкретный получатель. Остальные участники группы видят общее событие. Поздравление зашифровано, банковские операции остаются в истории кошелька. У публичной ссылки `/gift/:id` владелец появляется после проверки доступа к витрине и только у показанного экземпляра. В `EV.giftsUpdate` нет приватных данных. `client/src/components/gifts/` обслуживает профиль, уведомления в чате, каталог, рынок и админку. Недостающая сумма передаётся в существующее окно пополнения.
- `GiftArt.tsx` собирает графику выпуска и слои коллекционного экземпляра для сетки, карточки и публичной страницы. `GiftEntry` в профиле использует `GET /api/gifts/showcase/:type/:id?preview=1`, который возвращает до трёх видимых экземпляров с публичными полями даже для владельца. Дата в личной карточке берётся из сообщения доставки.
- `GET /api/gifts/chat/:id/recipients` и операция `buyChat` ограничивают получателей текущим чатом. В группе можно оплатить до 100 получателей одним запросом. Сервер проверяет каждого перед общим списанием. `buyLot` с `chatId` проверяет получателя так же. В канале покупатель получает карточку в «Избранном», владелец канала получает уведомление. Доставка в группе остаётся на своём месте в хронологии.
- v36 поднимает цену улучшения в активных версиях до цены подарка плюс 1 ТК, когда прежняя цена ниже или равна ей. Купленные экземпляры сохраняют версию. Новые версии требуют цену улучшения выше цены подарка. Коллекционная карточка показывает оценку из цены выпуска и вероятностей признаков, списанная сумма остаётся в истории кошелька.
- `server/src/bots/giftbot.ts` обрабатывает личный `@GiftBot`: выбор одного выпуска, количества, покупку себе с улучшением всех или без него и постраничный список. v36 добавляет `gift_bot_drafts`, `gift_bot_orders` и `gift_bot_order_items`. `purchaseGiftBotOrder` проверяет версию, запас, лимит, баланс и подтверждение, списывает полную цену и записывает экземпляры и сводку одной транзакцией. При количестве от шести выходом служит одна сводка. Варианты подтверждения одного экрана исключают друг друга.
- Магазин показывает отдельно исчерпанный тираж, лимит покупателя и недоступный тип подарка. `GET /api/gifts/entry/:type/:id` и список получателей чата возвращают допустимые для текущего покупателя типы в `accepts`. Для лотов рынка `mine` передаётся только продавцу. Итоговые проверки сделки остаются на сервере. Карточка в чате использует `GiftHero` и компактный блок признаков, а стили обычных сообщений исключают `gift-bubble`.
- Проверки: `server/test/gifts.test.ts`, `server/test/giftsMigration.test.ts`, `node --import tsx scripts/gifts-smoke.mjs` с Playwright и Chromium. Smoke запускает Vite, временную SQLite и реальный Socket.IO и покрывает скрепку, групповые покупки, викторину, статусы каталога и покупку с обязательным улучшением. Поддерживаются `PLAYWRIGHT_MODULE`, `CHROMIUM_PATH` и `SMOKE_OUTPUT`. Руководство в `docs/guide/gifts.md`.

## 5. Клиент и настраиваемые тексты

- Используй существующие pages/components/lib/store. HTTP, credentials, ошибки, device cookie, файловые URL и upload progress/abort находятся в `client/src/lib/api.ts`. Проверяй loading/error/empty/success и повтор важной операции.
- `main.tsx` восстанавливает устройство/тему и загружает надписи до динамического импорта приложения. `/secret/blooms` использует `client/src/blooms/entry.tsx` без запуска мессенджера.
- `client/src/styles/redesign.css` идёт после `global.css`. Перед правкой каскада прочитай `docs/development/redesign.md`. Переиспользуй токены и компоненты. Проверь обе темы, акцент, узкие экраны, safe-area, клавиатуру и reduced motion. Desktop использует footer аккаунта и общий frame настроек/админки.
- «Настройки → Мой профиль» открывает `MyProfileModal` из `client/src/components/ProfilePreview.tsx`. Тот использует DTO текущего аккаунта и открывает отдельное превью с выбранным зрителем. `ProfileIdentity.tsx` задаёт общую обложку и строки данных для личного профиля, превью и карточки собеседника. Проверяй сценарии через `scripts/redesign-smoke.mjs`, `scripts/ui-regressions-smoke.mjs` и `scripts/gifts-smoke.mjs`.
- `client/src/lib/overlay.ts` управляет `Modal`/`ContextMenu`: Escape закрывает верхний слой, Tab удерживает фокус, закрытие возвращает его инициатору. Учитывай visual viewport. Жест возврата не перехватывает поля, слайдеры, медиа и горизонтальный скролл. Очищай обработчики, таймеры и кадры.
- `OtpCodeInput` хранит пустые внутренние ячейки пробелами. Перед отправкой проверяй шесть цифр. Поиск изолирует loading/error/pagination по поколению запроса, возвращает фокус при очистке и позволяет повторить ошибку.
- `ChatView.tsx` группирует сообщения по календарному дню, каждый раздел ограничивает собственный закреплённый разделитель даты. Подарки разрывают группы пузырей.
- Composer меняет очередь вложений через ref, upload запускается вне state updater. Поддерживай повтор ошибок, тихую отмену, возврат неотправленного с сохранением нового ввода и черновик при прерванной отложенной отправке. При unmount отменяй upload и освобождай preview URL.
- `client/src/lib/externalLinks.ts` использует Telegram WebApp, новую вкладку или текущее окно при блокировке popup. Capture handler docs подключается до роутера. В Telegram WebView внутренние переходы используют навигацию документа. `scripts/help-links-smoke.mjs` требует свежий preview сборки и поддерживает `DOCS_SMOKE_URL`.
- Строки добавляй в `client/src/strings.ts` (`t`), `server/src/strings.ts` (`txt`), валидацию — в `shared/src/schemas.ts`. Замены администратором используют `shared/src/labels.ts`, `client/src/lib/labels.ts` и `server/src/labels.ts`. Сохраняй ключи, склонения и подстановки `{1}`, `{2}`. Серверные ключи имеют префикс `server.`. Основной язык — русский.
- Обновляй стандартный SVG одновременно в `client/public/logo.svg`, `client/public/logo-light.svg`, `docs/public/logo.svg` и `panel/public/favicon.svg`. Сохраняй обрезку, прозрачные углы и 64×64 для Sharp в `server/src/routes/pwa.ts`. В `/api/logo` и `/api/icon/:size` приоритет у загруженного логотипа. `client/public/brand-concepts/` — архив.

## 6. Боты, SDK и внешние сервисы

- Bot API `GET|POST /bot<токен>/<метод>` возвращает `{ ok: true, result: ... }` или `{ ok: false, error_code, description, ... }`. При новом методе проверь серверные маршруты, типы, updates/webhooks, синхронные `TimbaBot`/`TeleBot` и `AsyncTimbaBot`, `docs/api/` и `docs/bots/`. Сохраняй поддерживаемую Telegram-подобную совместимость и Python >= 3.8.
- SDK по умолчанию обращается к `https://timgram.ru`. Тесты подменяют `apihelper.API_URL` локальным HTTP-сервером. Для Bot API и платежей используй `server/test/bots.test.ts` и `server/test/botpay.test.ts`.
- Для экономики используй операции банка и сохраняй специальные значения, комиссии, лимиты, историю и идемпотентность. UI платежей проверяй вместе с подтверждением, защитой от повтора, правами и балансами.
- Sharp обрабатывает изображения, ffmpeg/ffprobe — видео. Docker содержит инструменты, предусмотрен fallback без ffmpeg, `FFMPEG=off` отключает обработку. При правке файлов проверь MIME, размер, права чтения, preview/thumb, очистку и `fileUrl`.
- Звонки используют Socket.IO, WebRTC и STUN/TURN. Для реальной проверки нужны разрешения микрофона/камеры и разные сети. Сохраняй согласование TURN secret с coturn, владельца файла и постоянство credentials.
- SMTP, push, GigaChat и транскрипция настраиваются в `.env.example` и `server/src/config.ts`. Локальные тесты могут подменять внешние API. Загрузка URL и вебхуки ботов по умолчанию запрещают приватные адреса. `BOT_ALLOW_PRIVATE_URLS=1` явно позволяет их.

## 7. Сборка, документация и smoke

- Build: Vite → `client/dist`, VitePress → `client/dist/site` с base `/site/`, `scripts/pack-timbabot.mjs` → wheel из `timbabot/pyproject.toml` без Python, `scripts/precompress.mjs` → `.br`/`.gz`. Vite может очистить справку. Правь исходники.
- Сервер раздаёт предсжатые файлы и immutable hashed assets. Пропавший JS старой сборки должен вернуть 404. Проверяй `server/test/static.test.ts` и `client/src/lib/lazy.ts` при изменении fallback или кэша.
- При изменении поведения обновляй `docs/guide/`, для ботов `docs/api/` и `docs/bots/`, для эксплуатации README и `.env.example`. Добавляй страницы в навигацию VitePress по необходимости.
- `scripts/redesign-smoke.mjs`, `scripts/transfer-sticker-smoke.mjs`, `scripts/ui-regressions-smoke.mjs`, `scripts/search-regressions-smoke.mjs` и `scripts/coin-reactions-smoke.mjs` запускаются через `node` против Vite с фикстурным API. Требуют Playwright/Chromium. См. `docs/development/redesign.md` и параметры `SMOKE_URL`, `CHROMIUM_PATH`, `PLAYWRIGHT_MODULE`.
- `node --import tsx scripts/capacity-bench.mjs` проверяет HTTP/Socket.IO на временной SQLite WAL. Настройки и критерии — в `docs/development/capacity.md`.

## 8. Docker, панель и деплой

- Образ `node:24-bookworm-slim` запускает `node --import tsx server/src/index.ts`. Compose содержит `timbagram`, `timbagram-dev`, `panel`, Tuwunel `matrix`, `caddy`, Cloudflare `tunnel` и coturn `turn`. Профили `dev` и `tunnel` включают соответствующие сервисы. `TEST_DATA=1` заполняет пустую тестовую БД. Храни отдельно исходники, prod, dev и panel data. Действующие пути смотри в конфигурации.
- Настройки панели — `panel/src/config.ts` и Compose. `prepareDev` в `panel/src/ops.ts` распаковывает точный SHA в `<PANEL_DATA_ROOT>/dev-source/<sha>` и монтирует readonly снимок. Образ `timbagram-dev-npm:latest` из `panel/Dev.Dockerfile` переиспользуется по хешу манифестов, lockfile и файлов запуска. В контейнере Fastify на 3001, Vite на 3000 для Caddy и панели. `panel/dev-vite.config.mjs` проксирует `/site/` в VitePress и ограничивает доступ к файлам. SHA хранится в метке контейнера. Сброс сохраняет выбранный коммит и пересоздаёт только тестовые данные.
- Базовый Compose сохраняет совместимость с панелями, которые собирают `timbagram-dev:latest`. При npm-запуске панель добавляет `panel/compose.dev.yml` из своего образа; при заданном собственном имени `PANEL_DEV_SERVICE` параметры npm задаются в `PANEL_COMPOSE_FILE`. Если npm-тест не отвечает, панель показывает последние строки журнала тестового контейнера. GitHub Actions обновляет только приложение. Для обновления кода панели после обновления исходников выполни `docker compose up -d --no-deps --build panel` на сервере.
- «Сразу в прод» передаёт показанный SHA в `deploy.start`. `images.cleanup` удаляет только старые `timbagram:sha-*`, оберегая образы контейнеров, теги `latest`/`prev` и `timbagram-dev:latest`, предыдущую версию и два запасных образа. Очистка и dev/prod операции взаимно блокируются, очередь перепроверяется после await перед dispatch.
- Проверки — `node --test panel/test/*.test.ts` c подставным Docker CLI и `node scripts/panel-smoke.mjs` с фикстурным API (`CHROMIUM_PATH`, `PLAYWRIGHT_MODULE`).
- Push в `main` в `.github/workflows/docker.yml` уведомляет панель. Прод запускает `workflow_dispatch` с `action=deploy` и опциональным SHA. Workflow проверяет принадлежность коммита main, сериализует деплои, собирает и проверяет образ до замены контейнера, сохраняет прошлый образ и ждёт `/api/app/status`.
- Реальный деплой, сброс баз и изменения внешней инфраструктуры требуют явной задачи. При обычных правках сохраняй настройки Caddy, TURN и Matrix.

## 9. Стиль и завершение

- Следуй соседнему коду и TypeScript strict. Используй `import type`. Избегай необоснованных `any` и `@ts-ignore`. Относительные TS-импорты в server/shared обычно с `.js`, в client без расширения, в panel с `.ts` по NodeNext.
- Ограничивай diff задачей, сохраняй форматирование, применяй команды из манифестов. Для изменения значимой логики добавляй тест конкретной регрессии. Не ослабляй типы или проверки ради прохождения.
- Сохраняй секреты, базы, uploads, `node_modules`, кэши, wheel и прочие артефакты вне Git. Проверь `.gitignore` и новые файлы.
- Проверь `git diff --check`, diff, статус и актуальность инструкций. Отчитайся о выполненных проверках и ограничениях.
