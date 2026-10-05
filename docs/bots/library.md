# Библиотека timbabot

**timbabot** — библиотека для Python, устроенная как pyTelegramBotAPI (telebot): те же классы, декораторы и имена методов. `TeleBot` — синоним `TimbaBot`, модули названы как у telebot, поэтому код для Telegram переносится заменой импорта: `import timbabot as telebot`.

## Установка

```bash
pip install ./timbabot
```

Команду выполняйте в каталоге, где лежит папка `timbabot`. Нужен Python 3.8 или новее, библиотека `requests` поставится сама.

## Создание бота

```python
from timbabot import TimbaBot

bot = TimbaBot("123456:TOKEN", parse_mode=None)
```

Токен — строка вида `123456:SECRET` без пробелов, иначе будет `ValueError`. Адрес `https://timgram.ru` зашит в библиотеку, указывать его не нужно.

Основные параметры конструктора:

| Параметр | Что делает |
| --- | --- |
| `parse_mode` | Разметка по умолчанию: `"HTML"`, `"Markdown"`, `"MarkdownV2"` или `None` |
| `threaded` | Обрабатывать обновления в потоках (по умолчанию да) |
| `num_threads` | Размер пула потоков |
| `skip_pending` | Пропустить накопившиеся обновления при запуске |
| `exception_handler` | Свой обработчик исключений |
| `use_class_middlewares` | Включить классы-прослойки `BaseMiddleware` |
| `state_storage` | Хранилище состояний, по умолчанию в памяти |
| `disable_notification`, `protect_content` | Значения по умолчанию для отправки |

## Запуск

| Метод | Когда использовать |
| --- | --- |
| `bot.infinity_polling()` | Обычный запуск: ошибки сети логируются, опрос продолжается |
| `bot.polling()` | То же, но падает на ошибке |
| `bot.run_webhook(port=8443)` + `set_webhook(url)` | Бот за публичным адресом, [вебхуки](/api/updates#webhook) |
| `bot.stop_polling()` | Остановка |
| `bot.skip_updates()` | Выбросить накопленное |

```python
bot.infinity_polling(timeout=20, skip_pending=True, allowed_updates=["message", "callback_query"])
```

## Ошибки

Ошибки сервера приходят как `timbabot.ApiTelegramException` с полями `error_code` и `description`. Ответ `429` библиотека переждёт сама.

```python
from timbabot import ApiTelegramException

try:
    bot.send_message(chat_id, "Привет")
except ApiTelegramException as e:
    if e.error_code == 403:
        print("Бота заблокировали")
```

## Что дальше

- [Обработчики](/bots/handlers)
- [Отправка сообщений](/bots/sending)
- [Кнопки и клавиатуры](/bots/keyboards)
- [Состояния и диалоги](/bots/states)
- [Оплата в ТК](/bots/payments)
- [Все методы Bot API](/api/methods)
