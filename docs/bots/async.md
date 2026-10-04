# Асинхронный бот

`AsyncTimbaBot` — тот же бот для `asyncio`, как `AsyncTeleBot` в telebot. Обработчики — `async def`, вызовы API ожидаются через `await`.

```python
import asyncio
from timbabot.async_timbabot import AsyncTimbaBot

bot = AsyncTimbaBot("123456:TOKEN")

@bot.message_handler(commands=["start"])
async def start(message):
    await bot.reply_to(message, "Привет!")

@bot.callback_query_handler(func=lambda c: True)
async def pressed(call):
    await bot.answer_callback_query(call.id, "Готово")

asyncio.run(bot.polling())
```

Сетевые вызовы идут тем же блокирующим HTTP-кодом, но в рабочих потоках, поэтому цикл событий не блокируется и дополнительных зависимостей (`aiohttp`) не нужно.

Всё, что описано для `TimbaBot`, работает и здесь: фильтры, состояния, прослойки (`middleware_handler`, `BaseMiddleware`), `register_next_step_handler`.
