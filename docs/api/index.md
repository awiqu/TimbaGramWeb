# Bot API

Bot API TimbaGram устроен как Telegram Bot API: адреса, имена методов, формат параметров и ответов совпадают. Если вы знаете Telegram, вы знаете и этот API; ниже перечислены отличия.

## Запрос

```
https://timgram.ru/bot<токен>/<метод>
```

Метод можно вызывать через `GET` и `POST`. Параметры передаются любым из способов:

- JSON (`Content-Type: application/json`);
- форма (`application/x-www-form-urlencoded`);
- строка запроса (`?chat_id=42&text=hi`);
- `multipart/form-data` для загрузки файлов (до 10 файлов в запросе).

Имя метода нечувствительно к регистру: `sendMessage` и `sendmessage` — одно и то же.

```bash
curl -s https://timgram.ru/bot123456:TOKEN/sendMessage \
  -H 'Content-Type: application/json' \
  -d '{"chat_id": 42, "text": "Привет!", "reply_markup": {"inline_keyboard": [[{"text": "Да", "callback_data": "yes"}]]}}'
```

## Ответ

```json
{ "ok": true, "result": { "message_id": 1234, "chat": { "id": 42, "type": "private" }, "text": "Привет!" } }
```

При ошибке HTTP-статус совпадает с `error_code`:

```json
{ "ok": false, "error_code": 400, "description": "Bad Request: chat_id is empty" }
```

Подробнее — в разделе [Ошибки и лимиты](/api/errors).

## Отличия от Telegram

| Область | Как в TimbaGram |
| --- | --- |
| Адрес | Всегда `https://timgram.ru`, своего сервера нет |
| inline-режим | Нет, `supports_inline_queries` всегда `false` |
| Платежи | Вместо валютных платежей [счета в ТК](/bots/payments): `sendInvoice`, `getInvoice`, `cancelInvoice`, `refundPayment`, `getMyBalance`, `getUserBalance`, `sendCoins`, `getMyTransactions` |
| Чек-листы | `sendChecklist`, `editMessageChecklist` |
| Поиск человека | `getUserByUsername` |
| Альбом | `sendMediaGroup` создаёт **одно** сообщение |
| Меню | Кнопка «Меню» всегда показывает команды |
| Мини-приложения | Кнопка `web_app` просто открывает адрес |
| Разметка | Текст без `parse_mode` понимается в родной разметке TimbaGram |
| Файлы | Ссылка на скачивание: `https://timgram.ru/file/bot<токен>/<file_path>` |

## Что дальше

- [Справочник методов](/api/methods)
- [Обновления и вебхуки](/api/updates)
- [Форматирование текста](/api/formatting)
- [Ошибки и лимиты](/api/errors)
