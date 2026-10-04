# Кнопки и клавиатуры

## Кнопки под сообщением

```python
from timbabot import types

kb = types.InlineKeyboardMarkup()
kb.row(types.InlineKeyboardButton("Да", callback_data="yes"),
       types.InlineKeyboardButton("Нет", callback_data="no"))
kb.add(types.InlineKeyboardButton("Сайт", url="https://timgram.ru"))
bot.send_message(chat_id, "Согласны?", reply_markup=kb)
```

У каждой кнопки задан **ровно один** из параметров:

| Параметр | Что делает |
| --- | --- |
| `callback_data` | Присылает боту обновление `callback_query`; до 64 знаков |
| `url` | Открывает адрес `http(s)://…` |
| `web_app` | Мини-приложений нет, кнопка просто открывает адрес |
| `copy_text` | Копирует текст в буфер |

Ограничения: текст кнопки до 64 знаков, не больше 8 кнопок в ряду и 100 кнопок всего.

### Нажатие

```python
@bot.callback_query_handler(func=lambda c: c.data == "yes")
def yes(call):
    bot.answer_callback_query(call.id, "Принято")           # короткое уведомление
    bot.edit_message_text("Вы согласились", call.message.chat.id, call.message.message_id)
```

`answer_callback_query` обязателен: пока бот не ответил, кнопка «крутится». Ждать ответа сервер готов 15 секунд. Параметры: `text` (до 200 знаков), `show_alert=True` (окно с кнопкой OK), `url`.

## Клавиатура под полем ввода

```python
kb = types.ReplyKeyboardMarkup(resize_keyboard=True, one_time_keyboard=True,
                               input_field_placeholder="Выберите ответ")
kb.row("Да", "Нет")
kb.add(types.KeyboardButton("Не знаю"))
bot.send_message(chat_id, "Ваш выбор?", reply_markup=kb)
```

Нажатие кнопки отправляет её текст сообщением. Убрать клавиатуру:

```python
bot.send_message(chat_id, "Готово", reply_markup=types.ReplyKeyboardRemove())
```

`types.ForceReply()` просит ответить именно на это сообщение.

## Быстрые клавиатуры

```python
from timbabot import util

kb = util.quick_markup({
    "Сайт": {"url": "https://timgram.ru"},
    "Да": {"callback_data": "yes"},
}, row_width=2)
```
