# Группы и каналы

## Как бот попадает в группу

Ботов добавляют в группу как обычных участников по `@логину`. Бот видит группу после этого, а владелец бота управляет в менеджере двумя настройками:

- **Вход в группы** (`can_join_groups`): можно ли добавлять бота в группы;
- **Режим приватности** (`privacy_mode`): что бот видит в группе.

Свои настройки бот может узнать методом `get_me()`: поля `can_join_groups` и `can_read_all_group_messages`.

## Что видит бот

С включённым режимом приватности (так по умолчанию) бот получает в группе только:

- команды, адресованные ему: `/start@имя_бота`, а команду без `@` получает бот, который отвечал последним, или единственный бот в чате;
- ответы на свои сообщения;
- сообщения с упоминанием `@имя_бота`.

Без приватности, а также администратору и владельцу чата, бот видит всё. Боты **не видят сообщений других ботов**.

В каналах бот-администратор получает `channel_post` и `edited_channel_post`.

## Управление

Нужные права бота зависят от метода: например, `ban_chat_member` и `restrict_chat_member` требуют права банить, `set_chat_title` и `set_chat_description` — менять информацию, `export_chat_invite_link` — приглашать.

```python
bot.get_chat(chat_id)
bot.get_chat_member(chat_id, user_id)       # .status: creator, administrator, member, …
bot.get_chat_member_count(chat_id)
bot.get_chat_administrators(chat_id)

bot.ban_chat_member(chat_id, user_id)
bot.unban_chat_member(chat_id, user_id)
bot.restrict_chat_member(chat_id, user_id, can_send_messages=False)  # заглушить
bot.promote_chat_member(chat_id, user_id, can_delete_messages=True)
bot.set_chat_permissions(chat_id, types.ChatPermissions(can_send_messages=True))
bot.set_chat_title(chat_id, "Новое название")
bot.set_chat_description(chat_id, "Описание, до 255 знаков")
link = bot.export_chat_invite_link(chat_id)
bot.leave_chat(chat_id)
```

## События участников

`my_chat_member_handler` срабатывает, когда бота добавили, удалили или заблокировали. Для событий остальных участников запросите `chat_member` в `allowed_updates`, а о вступлении и выходе сообщают типы сообщений `new_chat_members` и `left_chat_member`.

Если бот не участник чата, методы отвечают `403 Forbidden: bot is not a member of the group chat`.
