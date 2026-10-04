# Обработчики

Обработчик — функция, которую библиотека вызывает, когда приходит подходящее обновление. Регистрируются декораторами, как в telebot.

## Сообщения

```python
@bot.message_handler(commands=["start", "help"])
def welcome(message):
    bot.reply_to(message, "Привет!")

@bot.message_handler(regexp=r"^\d{4}$")
def code(message): ...

@bot.message_handler(content_types=["photo", "document"])
def files(message): ...

@bot.message_handler(chat_types=["group", "supergroup"], func=lambda m: "бот" in (m.text or ""))
def in_group(message): ...
```

Условия фильтра:

| Параметр | Что проверяет |
| --- | --- |
| `commands` | Сообщение начинается с команды из списка (без `/`); `/start@имя_бота` учитывается |
| `regexp` | Текст подходит под регулярное выражение |
| `func` | Ваша функция вернула истину |
| `content_types` | Тип содержимого (по умолчанию `["text"]`) |
| `chat_types` | `private`, `group`, `supergroup`, `channel` |

Если подходит несколько обработчиков, срабатывает первый зарегистрированный.

### Типы содержимого

`text`, `photo`, `video`, `animation`, `audio`, `voice`, `video_note`, `document`, `sticker`, `poll`, `checklist`, `new_chat_members`, `left_chat_member`, `checklist_tasks_done`, `checklist_tasks_added`, `invoice`, `successful_payment`.

Тип сообщения лежит в `message.content_type`. Для текста с форматированием удобны `message.html_text` и `message.entities`.

## Другие обновления

| Декоратор | Событие |
| --- | --- |
| `edited_message_handler` | Сообщение изменено |
| `channel_post_handler`, `edited_channel_post_handler` | Пост в канале и его правка |
| `callback_query_handler` | Нажата кнопка под сообщением |
| `poll_handler` | Состояние опроса изменилось |
| `poll_answer_handler` | Кто-то проголосовал в опросе бота |
| `my_chat_member_handler` | Бота добавили, убрали, заблокировали |
| `chat_member_handler` | Изменение участника чата (нужно запросить в `allowed_updates`) |
| `message_reaction_handler` | Реакция на сообщение (нужно запросить в `allowed_updates`) |

::: warning allowed_updates
По умолчанию сервер не присылает `chat_member` и `message_reaction`, как и Telegram. Перечислите нужные виды в `allowed_updates`: `bot.infinity_polling(allowed_updates=["message", "chat_member", "message_reaction"])`.
:::

## Следующий шаг и ответ

```python
@bot.message_handler(commands=["name"])
def ask(message):
    msg = bot.reply_to(message, "Как вас зовут?")
    bot.register_next_step_handler(msg, got_name)

def got_name(message):
    bot.send_message(message.chat.id, f"Приятно познакомиться, {message.text}!")
```

- `register_next_step_handler(message, fn, *args)`: следующее сообщение этого чата уйдёт в `fn`.
- `register_for_reply(message, fn)`: функция вызовется, когда ответят именно на это сообщение.
- `clear_step_handler(message)`, `clear_reply_handlers(message)` отменяют ожидание.

## Прослойки (middleware)

```python
@bot.middleware_handler(update_types=["message"])
def log(bot_instance, message):      # вызывается до обработчиков
    print(message.from_user.id, message.text)
```

Для классовых прослоек включите `TimbaBot(token, use_class_middlewares=True)` и унаследуйтесь от `BaseMiddleware` с методами `pre_process` и `post_process`. Верните из `pre_process` класс `CancelUpdate`, чтобы отбросить обновление, или `SkipHandler`, чтобы пропустить обработчик (`post_process` всё равно выполнится).

## Свои фильтры

```python
from timbabot import custom_filters

class IsAdmin(custom_filters.SimpleCustomFilter):
    key = "is_admin"
    def check(self, message):
        return message.from_user.id in ADMINS

bot.add_custom_filter(IsAdmin())

@bot.message_handler(is_admin=True, commands=["ban"])
def ban(message): ...
```

Встроенные фильтры (ключи для декораторов): `text`, `text_contains`, `text_startswith`, `is_reply`, `is_forwarded`, `is_digit`, `chat_id`, `state`. Фильтр `is_chat_admin` нужно добавить самому: `bot.add_custom_filter(custom_filters.IsAdminFilter(bot))`.

## Данные кнопок

`timbabot.callback_data.CallbackData` собирает и разбирает `callback_data` с префиксом и полями; длина строки не больше 64 знаков.

```python
from timbabot.callback_data import CallbackData, CallbackDataFilterAdvanced

bot.add_custom_filter(CallbackDataFilterAdvanced())
vote = CallbackData("choice", prefix="vote")

kb.add(types.InlineKeyboardButton("Да", callback_data=vote.new(choice="yes")))

@bot.callback_query_handler(func=None, config=vote.filter(choice="yes"))
def yes(call):
    choice = vote.parse(call.data)["choice"]
```
