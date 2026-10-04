# Отправка сообщений

`chat_id` — число (для личного чата это id пользователя, он же `message.chat.id`) или `@имя` публичной группы или канала.

## Текст

```python
bot.send_message(chat_id, "Привет!", parse_mode="HTML")
bot.reply_to(message, "Ответ на сообщение")
bot.send_chat_action(chat_id, "typing")      # «печатает…»
```

Форматирование: [родная разметка, HTML и Markdown](/api/formatting).

## Файлы

Файл можно передать:

- как `file_id` (файл, который бот уже получал);
- как ссылку `https://…` (сервер скачает сам);
- как открытый файл `open("a.png", "rb")`, `bytes` или `types.InputFile`;
- как кортеж `("имя.png", bytes)`.

```python
bot.send_photo(chat_id, open("cat.png", "rb"), caption="Кот")
bot.send_document(chat_id, ("report.csv", data))
bot.send_voice(chat_id, open("v.ogg", "rb"))
bot.send_video_note(chat_id, open("circle.mp4", "rb"))
```

Методы: `send_photo`, `send_document`, `send_audio`, `send_video`, `send_animation`, `send_voice`, `send_video_note`, `send_sticker`.

### Альбом

```python
bot.send_media_group(chat_id, [
    types.InputMediaPhoto(open("1.png", "rb"), caption="Подпись"),
    types.InputMediaPhoto(open("2.png", "rb")),
])
```

В TimbaGram альбом — **одно сообщение**; список вложений лежит в `message.attachments`. Размер файла ограничен настройкой сервера.

### Скачивание

```python
file = bot.get_file(message.photo[-1].file_id)
data = bot.download_file(file.file_path)
```

Файл доступен по адресу `https://timgram.ru/file/bot<токен>/<file_path>`; получить его может только бот, у которого есть доступ к сообщению.

## Опросы

```python
bot.send_poll(chat_id, "Куда едем?", ["Озеро", "Горы", "Дома"], is_anonymous=False)

bot.send_poll(chat_id, "2+2?", ["3", "4"], type="quiz",
              correct_option_id=1, explanation="Школа")

bot.stop_poll(chat_id, message_id)
```

От 2 до 10 вариантов, вопрос до 255 знаков, вариант до 100, пояснение до 200.

## Чек-листы

```python
bot.send_checklist(chat_id, title="Купить", tasks=["Хлеб", "Молоко"], others_can_add_tasks=True)
bot.edit_message_checklist(chat_id, message_id, ...)
```

До 30 пунктов.

## Реакции

```python
bot.set_message_reaction(chat_id, message_id, ["👍"])   # список вроде REACTIONS приложения
bot.set_message_reaction(chat_id, message_id, [])        # убрать
```

Допустимы только эмодзи из набора реакций приложения (👍 ❤️ 🔥 😂 😮 😢 👎 🎉 и другие).

## Правка, удаление, пересылка

```python
bot.edit_message_text("Новый текст", chat_id, message_id)
bot.edit_message_caption("Подпись", chat_id, message_id)
bot.edit_message_reply_markup(chat_id, message_id, reply_markup=None)

bot.delete_message(chat_id, message_id)
bot.delete_messages(chat_id, [id1, id2])

bot.forward_message(to_chat, from_chat, message_id)
bot.copy_message(to_chat, from_chat, message_id)

bot.pin_chat_message(chat_id, message_id)
bot.unpin_chat_message(chat_id, message_id)
bot.unpin_all_chat_messages(chat_id)
```

## Профиль бота

```python
bot.set_my_name("Кофейня")
bot.set_my_description("Принимаю заказы на кофе")
bot.set_my_short_description("Кофе за ТК")
bot.set_my_commands([types.BotCommand("buy", "Купить")])
```

Кнопка «Меню» всегда показывает команды; `set_chat_menu_button` принимает только `commands` и `default`.

## Поиск человека

```python
user = bot.get_user_by_username("@vasya")   # types.User: id, имя, is_bot, is_premium
```

Если такого нет — `ApiTelegramException` 400 `user not found`. Лимит: 120 запросов в минуту.
