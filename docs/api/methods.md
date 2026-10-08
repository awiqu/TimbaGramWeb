# Методы

Все методы вызываются как `https://timgram.ru/bot<токен>/<метод>`. Если параметр помечен «обязательный» и не передан, придёт `400 Bad Request: <параметр> is empty`.

## Бот

| Метод | Параметры | Что делает |
| --- | --- | --- |
| `getMe` | | Данные бота; в ответе `can_join_groups`, `can_read_all_group_messages`, `supports_inline_queries` |
| `logOut`, `close` | | Заглушки: возвращают `true` |
| `setMyCommands` | `commands` — массив `{command, description}` | Команды в меню бота |
| `getMyCommands`, `deleteMyCommands` | | Прочитать и очистить команды |
| `setMyName`, `getMyName` | `name` | Имя бота (до 64 знаков) |
| `setMyDescription`, `getMyDescription` | `description` | Описание «Что умеет этот бот?» (до 512) |
| `setMyShortDescription`, `getMyShortDescription` | `short_description` | «О боте» (до 120) |
| `setChatMenuButton`, `getChatMenuButton` | `menu_button` | Принимает только `commands` и `default` |

## Обновления

| Метод | Параметры | Что делает |
| --- | --- | --- |
| `getUpdates` | `offset`, `limit` (1–100), `timeout` (до 50 с), `allowed_updates` | Long polling. Подробнее: [обновления](/api/updates) |
| `setWebhook` | `url`, `secret_token`, `allowed_updates`, `drop_pending_updates` | Включить вебхук |
| `deleteWebhook` | `drop_pending_updates` | Выключить вебхук |
| `getWebhookInfo` | | Состояние вебхука и очереди |
| `answerCallbackQuery` | `callback_query_id` (обяз.), `text` (до 200), `show_alert`, `url` | Ответ на нажатие кнопки |

## Отправка

Общие параметры всех методов отправки: `chat_id` (обязательный, число или `@имя`), `reply_to_message_id` или `reply_parameters`, `allow_sending_without_reply`, `disable_notification`, `protect_content`, `reply_markup`.

| Метод | Особые параметры |
| --- | --- |
| `sendMessage` | `text`, `parse_mode`, `entities`, `link_preview_options` |
| `sendPhoto` | `photo`, `caption`, `parse_mode`, `caption_entities` |
| `sendDocument`, `sendAudio`, `sendVideo`, `sendAnimation` | то же, с полем `document`, `audio`, `video`, `animation` |
| `sendVoice` | `voice` |
| `sendVideoNote` | `video_note`: кружок |
| `sendMediaGroup` | `media` — 2–10 объектов `InputMedia*`. Результат — одно сообщение |
| `sendSticker` | `sticker` |
| `sendPoll` | `question`, `options`, `is_anonymous`, `type` (`regular`/`quiz`), `allows_multiple_answers`, `correct_option_id`, `explanation`, `open_period`, `close_date` |
| `stopPoll` | `chat_id`, `message_id` |
| `sendChecklist` | `checklist` или `title` и `tasks`, `others_can_add_tasks` |
| `editMessageChecklist` | `chat_id`, `message_id`, `checklist` |
| `sendChatAction` | `action`: `typing`, `upload_photo`, `record_voice`… (`record_voice` и `record_video_note` показывают «записывает голосовое…» и «записывает видео…», остальные — «печатает…») |
| `setMessageReaction` | `chat_id`, `message_id`, `reaction` — массив эмодзи, `[]` убирает |
| `forwardMessage`, `forwardMessages` | `from_chat_id`, `message_id` / `message_ids` |
| `copyMessage`, `copyMessages` | то же |

**Файлы.** Поле файла принимает `file_id`, ссылку `https://…` или загрузку в `multipart/form-data` (`attach://имя` для альбомов). Размер ограничен настройкой сервера.

## Изменение

| Метод | Параметры |
| --- | --- |
| `editMessageText` | `chat_id`, `message_id`, `text`, `parse_mode`, `entities`, `reply_markup` |
| `editMessageCaption` | `chat_id`, `message_id`, `caption`, `reply_markup` |
| `editMessageReplyMarkup` | `chat_id`, `message_id`, `reply_markup` |
| `deleteMessage`, `deleteMessages` | `chat_id`, `message_id` / `message_ids` |
| `pinChatMessage`, `unpinChatMessage` | `chat_id`, `message_id` |
| `unpinAllChatMessages` | `chat_id` |

## Чаты и участники

| Метод | Что делает |
| --- | --- |
| `getChat` | Сведения о чате |
| `getUserByUsername` | Найти человека по `@имени`; 400 `user not found`, если нет. 120 вызовов в минуту |
| `getChatMember` | Статус участника |
| `getChatMemberCount` (`getChatMembersCount`) | Число участников |
| `getChatAdministrators` | Список администраторов |
| `leaveChat` | Выйти из чата |
| `banChatMember` (`kickChatMember`), `unbanChatMember` | Бан и разбан; нужно право банить |
| `restrictChatMember` | Заглушить или вернуть возможность писать |
| `promoteChatMember` | Выдать права администратора |
| `setChatPermissions` | Права по умолчанию в чате |
| `setChatTitle`, `setChatDescription` | Название и описание (до 255 знаков); нужно право менять информацию |
| `exportChatInviteLink` | Ссылка-приглашение; нужно право приглашать |
| `getUserProfilePhotos` | Фото профиля |
| `getFile` | Путь к файлу для скачивания |

## ТимбаКоины

| Метод | Параметры | Что делает |
| --- | --- | --- |
| `sendInvoice` | `chat_id`, `title` (до 32), `description` (до 255), `payload` (до 128), `amount` (или `total_amount`, или `prices`), `expires_in` | Счёт с кнопкой «Оплатить» |
| `getInvoice` | `invoice_id` | Состояние счёта |
| `cancelInvoice` | `invoice_id` | Отмена неоплаченного счёта |
| `refundPayment` | `invoice_id` | Возврат из кассы бота |
| `getMyBalance` | | `{balance, infinite, wallet, currency: "TK"}` |
| `getUserBalance` | `user_id` | Баланс человека, знакомого боту |
| `sendCoins` | `user_id`, `amount`, `comment` | Выплата из кассы |
| `getMyTransactions` | `offset`, `limit` (1–100, по умолчанию 50) | Журнал кассы, новые первыми |

Подробности и пример: [Оплата в ТК](/bots/payments).

## Скачивание файла

```
GET https://timgram.ru/file/bot<токен>/<file_path>
```

`file_path` берётся из ответа `getFile`. Доступны только файлы, к которым у бота есть доступ. Ответ отдаётся как вложение; несуществующий или чужой файл даёт `404`.
