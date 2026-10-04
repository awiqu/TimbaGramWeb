# timbabot

Python-библиотека для ботов **ТимбаГрам**. Повторяет [pyTelegramBotAPI](https://github.com/eternnoir/pyTelegramBotAPI): те же классы, обработчики и имена методов, поэтому код для `telebot` переносится заменой импорта.

```bash
pip install ./timbabot          # из корня проекта
```

1. На timgram.ru откройте Настройки → **Расширенные настройки** → **Боты** → «Создать бота» (20 ТК, при удалении бота деньги не возвращаются). Токен — на странице бота.
2. Команды для меню слева от поля ввода: редактор команд на странице бота или `bot.set_my_commands(...)`.

```python
from timbabot import TimbaBot, types

bot = TimbaBot("123456:TOKEN")          # бот всегда работает с https://timgram.ru

@bot.message_handler(commands=["start"])
def start(message):
    kb = types.InlineKeyboardMarkup()
    kb.add(types.InlineKeyboardButton("Нажми", callback_data="hi"))
    bot.send_message(message.chat.id, "Привет!", reply_markup=kb)

@bot.callback_query_handler(func=lambda c: c.data == "hi")
def hi(call):
    bot.answer_callback_query(call.id, "Привет-привет!")

bot.infinity_polling()
```

`TeleBot` — синоним `TimbaBot`; `AsyncTimbaBot` (`timbabot.async_timbabot`) — то же для `asyncio` (`await bot.send_message(...)`, обработчики `async def`).

## Что есть

- Обработчики: `message_handler(commands, regexp, func, content_types, chat_types, …)`, `edited_message_handler`, `channel_post_handler`, `callback_query_handler`, `poll_handler`, `poll_answer_handler`, `my_chat_member_handler`, `chat_member_handler`, `message_reaction_handler`; `register_next_step_handler`, `register_for_reply`, middleware (`middleware_handler`, `BaseMiddleware`), состояния (`StatesGroup`, `set_state`, `retrieve_data`), свои фильтры (`SimpleCustomFilter`, `AdvancedCustomFilter`), `CallbackData`.
- Отправка: текст, фото, документы, аудио, видео, анимации, голосовые, видеосообщения, альбомы, стикеры, **опросы** (`send_poll`, `stop_poll`), **чек-листы** (`send_checklist`, `edit_message_checklist`), **реакции** (`set_message_reaction`), правка, удаление, пересылка, копирование, закрепление, `send_chat_action`.
- Файлы можно передавать по `file_id`, по URL, как `bytes`, файловый объект, `types.InputFile` или кортеж `("имя.png", bytes)`.
- **ТК:** `send_invoice` (счёт с кнопкой «Оплатить»; когда его оплатят, придёт сообщение с `content_type == "successful_payment"`), `get_invoice`, `cancel_invoice`, `refund_payment`, `get_my_balance`, `get_user_balance`, `send_coins` (выплата из кассы бота), `get_my_transactions`. Касса бота — его собственный счёт; на странице бота в менеджере её можно заменить на баланс создателя.
- Поиск человека: `get_user_by_username("@имя")` → `types.User` (id, имя, `is_bot`, `is_premium`); нет такого — `ApiTelegramException` 400 `user not found`.
- Управление группами и каналами: участники, права, бан, ссылки-приглашения, название и описание.
- `get_updates`/`polling`/`infinity_polling` и вебхуки (`set_webhook`, `run_webhook`).
- Ошибки сервера — `timbabot.ApiTelegramException` (`error_code`, `description`); `429` библиотека переждёт сама.

Отличия от Telegram: нет inline-режима, платежей, геолокации и контактов; альбом — одно сообщение; текст без `parse_mode` идёт в родной разметке ТимбаГрама (`**жирный**`, `__курсив__`).

## Примеры

`examples/shop_bot.py` (счёт в ТК, оплата, подарок из кассы), `examples/echo_bot.py`, `examples/poll_bot.py` (то же, что делает @testbot: строки текста → опрос), `examples/keyboard_bot.py` (кнопки, клавиатура ответов, чек-лист, реакции).

## Тесты

```bash
pip install -e ".[test]" && pytest
```
