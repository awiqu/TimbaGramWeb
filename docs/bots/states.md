# Состояния и диалоги

Для сценариев из нескольких шагов (анкета, заказ) есть два способа.

## Следующий шаг

Простой: «следующее сообщение пойдёт сюда», см. [Обработчики](/bots/handlers#следующий-шаг-и-ответ).

## Состояния

Состояния привязаны к паре «чат, пользователь» и переживают любое число сообщений.

```python
from timbabot import TimbaBot
from timbabot.handler_backends import State, StatesGroup

bot = TimbaBot("123456:TOKEN")

class Form(StatesGroup):
    name = State()
    age = State()

@bot.message_handler(commands=["form"])
def start(message):
    bot.set_state(message.from_user.id, Form.name, message.chat.id)
    bot.send_message(message.chat.id, "Как вас зовут?")

@bot.message_handler(state=Form.name)
def got_name(message):
    with bot.retrieve_data(message.from_user.id, message.chat.id) as data:
        data["name"] = message.text
    bot.set_state(message.from_user.id, Form.age, message.chat.id)
    bot.send_message(message.chat.id, "Сколько вам лет?")

@bot.message_handler(state=Form.age, is_digit=True)
def got_age(message):
    with bot.retrieve_data(message.from_user.id, message.chat.id) as data:
        bot.send_message(message.chat.id, f"{data['name']}, {message.text} лет. Записал.")
    bot.delete_state(message.from_user.id, message.chat.id)
```

| Метод | Что делает |
| --- | --- |
| `set_state(user_id, state, chat_id)` | Установить состояние |
| `get_state(user_id, chat_id)` | Узнать текущее |
| `delete_state(user_id, chat_id)` | Сбросить состояние |
| `retrieve_data(user_id, chat_id)` | Контекст с данными: `with … as data:` |
| `add_data(user_id, chat_id, **kw)` | Добавить поля |
| `reset_data(user_id, chat_id)` | Очистить данные |

::: warning Хранилище в памяти
По умолчанию состояния лежат в памяти процесса и пропадают при перезапуске бота. Для постоянного хранения передайте свой `state_storage=` (наследник `StateStorageBase`).
:::
