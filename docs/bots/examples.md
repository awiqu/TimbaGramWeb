# Примеры

В папке `timbabot/examples` лежат четыре готовых бота. Запуск: `python examples/echo_bot.py 123456:ТОКЕН`.

| Файл | Что показывает |
| --- | --- |
| `echo_bot.py` | Минимальный бот, повторяет сообщения |
| `poll_bot.py` | Делает то же, что @testbot: строки текста становятся опросом |
| `keyboard_bot.py` | Кнопки, клавиатура ответов, чек-лист, реакции, `CallbackData` |
| `shop_bot.py` | Счёт в ТК, оплата, возврат, подарок из кассы |

## Эхо-бот

Повторяет всё, что ему написали.

```python
from timbabot import TimbaBot

bot = TimbaBot("123456:ТОКЕН")

@bot.message_handler(func=lambda m: True)
def echo(message):
    bot.reply_to(message, message.text)

bot.infinity_polling()
```

## Опрос из текста

Первая строка сообщения становится вопросом, остальные — вариантами ответа.

```python
@bot.message_handler(content_types=["text"])
def make_poll(message):
    lines = [l.strip() for l in message.text.splitlines() if l.strip()]
    if len(lines) < 3:
        return bot.reply_to(message, "Напишите вопрос и минимум два варианта, каждый с новой строки.")
    bot.send_poll(message.chat.id, lines[0], lines[1:11], is_anonymous=False)
```

## Магазин {#shop-bot}

Команда `/buy` выставляет счёт на 30 ТК, а после оплаты бот благодарит.

```python
@bot.message_handler(commands=["buy"])
def buy(message):
    bot.send_invoice(message.chat.id, title="Кофе", description="Чашка кофе с собой",
                     payload=f"coffee:{message.from_user.id}", amount=30)

@bot.message_handler(content_types=["successful_payment"])
def paid(message):
    pay = message.successful_payment
    bot.send_message(message.chat.id, f"Спасибо! Оплачено {pay.total_amount} ТК.")
```

Подробнее о счетах: [Оплата в ТК](/bots/payments).
