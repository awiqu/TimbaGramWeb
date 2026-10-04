# Быстрый старт

## 1. Создайте бота

1. Настройки → **Расширенные настройки** → **Боты** → «Создать бота».
2. Задайте имя и логин. Логин **должен оканчиваться на `bot`** (например, `coffee_bot`).
3. Создание стоит **20 ТК** (цену может изменить администратор). При удалении бота деньги не возвращаются.
4. Откройте страницу бота и скопируйте **токен** вида `123456:SECRET`.

::: danger Токен — это пароль бота
Тот, у кого есть токен, управляет ботом. Не публикуйте его и не коммитьте в репозиторий. Если токен утёк, выпустите новый на странице бота («Выпустить новый токен»).
:::

## 2. Поставьте библиотеку

Нужен Python 3.8+. Из корня репозитория:

```bash
pip install ./timbabot
```

## 3. Напишите бота

```python
from timbabot import TimbaBot, types

bot = TimbaBot("123456:TOKEN")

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

Запустите файл и напишите боту `/start` в TimbaGram.

## 4. Добавьте команды

Меню слева от поля ввода показывает команды бота. Задать их можно двумя способами:

- редактором на странице бота в менеджере;
- из кода:

```python
bot.set_my_commands([
    types.BotCommand("start", "Начать"),
    types.BotCommand("help", "Что я умею"),
])
```

Название команды: строчная латиница, цифры и `_`, до 32 символов. Описание — 1–256 символов, команд до 100.

## Без библиотеки

Тот же бот на чистом HTTP:

```bash
curl https://timgram.ru/bot123456:TOKEN/getMe
curl -X POST https://timgram.ru/bot123456:TOKEN/sendMessage \
  -H 'Content-Type: application/json' \
  -d '{"chat_id": 42, "text": "Привет!"}'
```
