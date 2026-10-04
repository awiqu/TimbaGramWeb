import io
import json

import pytest

import timbabot
from timbabot import apihelper, types
from conftest import TOKEN, message_json


def sent(server, method="sendMessage"):
    return server.last(method)


def test_calls_the_method_url_with_the_token_and_reads_the_result(server, bot):
    server.reply("getMe", {"id": 5, "is_bot": True, "first_name": "Бот", "username": "my_bot", "can_join_groups": True})
    me = bot.get_me()
    assert server.last().token == TOKEN and server.last().method == "getMe"
    assert me.username == "my_bot" and me.is_bot and me.can_join_groups
    assert bot.user.id == 5


def test_send_message_encodes_parameters_like_a_form(server, bot):
    server.reply("sendMessage", message_json("ok"))
    kb = types.InlineKeyboardMarkup().add(types.InlineKeyboardButton("A", callback_data="a"))
    m = bot.send_message(7, "Привет", parse_mode="HTML", disable_notification=True, reply_to_message_id=3, reply_markup=kb)
    c = sent(server)
    assert c.fields["chat_id"] == "7" and c.fields["text"] == "Привет" and c.fields["parse_mode"] == "HTML"
    assert c.fields["disable_notification"] == "true"
    assert c.fields["reply_to_message_id"] == "3"
    assert c.json("reply_markup") == {"inline_keyboard": [[{"text": "A", "callback_data": "a"}]]}
    assert "protect_content" not in c.fields and "entities" not in c.fields
    assert isinstance(m, types.Message) and m.text == "ok"


def test_default_parse_mode_and_notification_settings(server):
    b = timbabot.TimbaBot(TOKEN, parse_mode="HTML", disable_notification=True, threaded=False)
    server.reply("sendMessage", message_json("x"))
    b.send_message(7, "<b>x</b>")
    assert sent(server).fields["parse_mode"] == "HTML" and sent(server).fields["disable_notification"] == "true"
    b.send_message(7, "x", parse_mode="MarkdownV2", disable_notification=False)
    assert sent(server).fields["parse_mode"] == "MarkdownV2" and sent(server).fields["disable_notification"] == "false"


def test_entities_replace_the_parse_mode(server, bot):
    server.reply("sendMessage", message_json("x"))
    bot.send_message(7, "bold", parse_mode="HTML", entities=[types.MessageEntity("bold", 0, 4)])
    c = sent(server)
    assert "parse_mode" not in c.fields and c.json("entities") == [{"type": "bold", "offset": 0, "length": 4}]


def test_reply_to_uses_the_chat_and_message_of_the_original(server, bot):
    server.reply("sendMessage", message_json("ok"))
    bot.reply_to(types.Message.de_json(message_json("q", chat_id=-9, message_id=42)), "a")
    c = sent(server)
    assert c.fields["chat_id"] == "-9" and c.fields["reply_to_message_id"] == "42"


def test_errors_become_exceptions_with_code_and_description(server, bot):
    server.error("sendMessage", 403, "Forbidden: bot was blocked by the user")
    with pytest.raises(apihelper.ApiTelegramException) as e:
        bot.send_message(7, "x")
    assert e.value.error_code == 403 and e.value.description == "Forbidden: bot was blocked by the user"
    assert e.value.function_name == "sendMessage"
    assert isinstance(e.value, timbabot.ApiTelegramException)


def test_a_wrong_address_is_an_http_exception(server, bot):
    # a server that answers something that is not the Bot API
    server.replies["getMe"] = {"nope": True}
    with pytest.raises(apihelper.ApiHTTPException):
        bot.get_me()


def test_429_is_waited_out_and_repeated(server, bot, monkeypatch):
    waited = []
    monkeypatch.setattr(apihelper.time, "sleep", lambda s: waited.append(s))
    server.reply_once("sendMessage", ok=False, error_code=429, description="Too Many Requests: retry after 2", parameters={"retry_after": 2})
    server.reply("sendMessage", message_json("ok"))
    assert bot.send_message(7, "x").text == "ok"
    assert waited == [2] and len(server.calls_of("sendMessage")) == 2


def test_token_must_look_like_one():
    with pytest.raises(ValueError):
        timbabot.TimbaBot("no-colon")
    with pytest.raises(ValueError):
        timbabot.TimbaBot("1:has space")
    timbabot.TimbaBot("whatever", validate_token=False)


def test_photo_by_id_is_a_field_and_by_file_is_an_upload(server, bot):
    server.reply("sendPhoto", message_json(None, photo=[{"file_id": "f", "file_unique_id": "f", "width": 1, "height": 1, "file_size": 1}]))
    bot.send_photo(7, "FILE_ID", caption="подпись")
    c = sent(server, "sendPhoto")
    assert c.fields["photo"] == "FILE_ID" and c.fields["caption"] == "подпись" and not c.files

    png = b"\x89PNG\r\n\x1a\n" + b"0" * 20
    bot.send_photo(7, png)
    c = sent(server, "sendPhoto")
    assert "photo" not in c.fields
    assert c.files["photo"][0] == "file.png" and c.files["photo"][2] == png

    bot.send_photo(7, io.BytesIO(b"abc"))
    assert sent(server, "sendPhoto").files["photo"][2] == b"abc"

    bot.send_photo(7, types.InputFile(b"data", "cat.jpg"))
    assert sent(server, "sendPhoto").files["photo"][0] == "cat.jpg"

    bot.send_photo(7, ("hello.webp", b"RIFFxxxxWEBP"))
    assert sent(server, "sendPhoto").files["photo"][0] == "hello.webp"


def test_documents_voice_video_and_notes(server, bot):
    for m in ("sendDocument", "sendVoice", "sendVideo", "sendVideoNote", "sendAnimation", "sendAudio"):
        server.reply(m, message_json(None))
    bot.send_document(7, ("notes.txt", b"hi"), caption="файл", visible_file_name=None)
    assert sent(server, "sendDocument").files["document"][0] == "notes.txt"
    bot.send_document(7, b"hi", visible_file_name="renamed.txt")
    assert sent(server, "sendDocument").files["document"][0] == "renamed.txt"
    bot.send_voice(7, b"OggS-x", duration=4)
    c = sent(server, "sendVoice")
    assert c.files["voice"][0] == "file.ogg" and c.fields["duration"] == "4"
    bot.send_video(7, "VID", duration=3, width=640, height=480)
    c = sent(server, "sendVideo")
    assert (c.fields["video"], c.fields["duration"], c.fields["width"], c.fields["height"]) == ("VID", "3", "640", "480")
    bot.send_video_note(7, b"\x00\x00\x00\x18ftypmp42", duration=2, length=240)
    c = sent(server, "sendVideoNote")
    assert c.files["video_note"][0] == "file.mp4" and c.fields["length"] == "240"
    bot.send_animation(7, "https://x.example/a.gif")
    assert sent(server, "sendAnimation").fields["animation"] == "https://x.example/a.gif"
    bot.send_audio(7, "AUD")
    assert sent(server, "sendAudio").fields["audio"] == "AUD"


def test_media_group_names_the_files(server, bot):
    server.reply("sendMediaGroup", [message_json(None, media_group_id="1")])
    a, b = io.BytesIO(b"aaa"), io.BytesIO(b"bbb")
    res = bot.send_media_group(7, [types.InputMediaPhoto(a, caption="альбом"), types.InputMediaPhoto("FILE_ID"), types.InputMediaVideo(b)])
    c = sent(server, "sendMediaGroup")
    media = c.json("media")
    assert [m["type"] for m in media] == ["photo", "photo", "video"]
    assert media[0]["caption"] == "альбом" and media[1]["media"] == "FILE_ID"
    assert media[0]["media"].startswith("attach://") and media[2]["media"].startswith("attach://")
    names = {m["media"][len("attach://"):] for m in (media[0], media[2])}
    assert names == set(c.files)
    assert isinstance(res[0], types.Message) and res[0].media_group_id == "1"


def test_poll_checklist_and_reactions(server, bot):
    server.reply("sendPoll", message_json(None, poll={"id": "1", "question": "Q", "options": [], "total_voter_count": 0, "is_closed": False, "is_anonymous": True, "type": "regular", "allows_multiple_answers": False}))
    m = bot.send_poll(7, "Любимый цвет?", ["Красный", types.InputPollOption("Синий")], is_anonymous=False, type="quiz", correct_option_id=1, open_period=60, explanation="Потому")
    c = sent(server, "sendPoll")
    assert c.json("options") == ["Красный", {"text": "Синий"}] and c.fields["is_anonymous"] == "false"
    assert c.fields["type"] == "quiz" and c.fields["correct_option_id"] == "1" and c.fields["open_period"] == "60"
    assert m.poll.id == "1"

    server.reply("stopPoll", {"id": "1", "question": "Q", "options": [{"text": "A", "voter_count": 1}], "total_voter_count": 1, "is_closed": True, "is_anonymous": True, "type": "regular", "allows_multiple_answers": False})
    assert bot.stop_poll(7, 55).is_closed is True and sent(server, "stopPoll").fields["message_id"] == "55"

    server.reply("sendChecklist", message_json(None))
    bot.send_checklist(7, title="Купить", tasks=["Хлеб", "Молоко"])
    assert sent(server, "sendChecklist").json("checklist") == {"title": "Купить", "tasks": [{"id": 1, "text": "Хлеб"}, {"id": 2, "text": "Молоко"}]}
    bot.send_checklist(7, types.InputChecklist("Дела", ["раз"], others_can_add_tasks=True))
    assert sent(server, "sendChecklist").json("checklist")["others_can_add_tasks"] is True
    server.reply("editMessageChecklist", message_json(None))
    bot.edit_message_checklist(7, 5, types.InputChecklist("Дела", [types.InputChecklistTask(1, "раз")]))
    assert sent(server, "editMessageChecklist").fields["message_id"] == "5"
    with pytest.raises(ValueError):
        bot.send_checklist(7)

    bot.set_message_reaction(7, 5, ["🔥"])
    assert sent(server, "setMessageReaction").json("reaction") == [{"type": "emoji", "emoji": "🔥"}]
    bot.set_message_reaction(7, 5, [types.ReactionTypeEmoji("👍")], is_big=True)
    assert sent(server, "setMessageReaction").json("reaction") == [{"type": "emoji", "emoji": "👍"}]
    bot.set_message_reaction(7, 5, [])
    assert sent(server, "setMessageReaction").json("reaction") == []


def test_editing_deleting_forwarding_pinning(server, bot):
    server.reply("editMessageText", message_json("new"))
    kb = types.InlineKeyboardMarkup().add(types.InlineKeyboardButton("B", callback_data="b"))
    bot.edit_message_text("new", 7, 4, reply_markup=kb)
    c = sent(server, "editMessageText")
    assert (c.fields["chat_id"], c.fields["message_id"], c.fields["text"]) == ("7", "4", "new") and c.json("reply_markup")["inline_keyboard"][0][0]["text"] == "B"
    bot.edit_message_text("x", 7, 4)
    assert "reply_markup" not in sent(server, "editMessageText").fields
    server.reply("editMessageReplyMarkup", message_json("t"))
    bot.edit_message_reply_markup(7, 4)
    assert sent(server, "editMessageReplyMarkup").fields["message_id"] == "4"
    server.reply("editMessageCaption", message_json(None))
    bot.edit_message_caption("подпись", 7, 4)
    assert sent(server, "editMessageCaption").fields["caption"] == "подпись"
    assert bot.delete_message(7, 4) is True and sent(server, "deleteMessage").fields["message_id"] == "4"
    bot.delete_messages(7, [1, 2])
    assert sent(server, "deleteMessages").json("message_ids") == [1, 2]
    server.reply("forwardMessage", message_json("fwd"))
    assert bot.forward_message(7, 8, 3).text == "fwd"
    server.reply("copyMessage", {"message_id": 77})
    assert bot.copy_message(7, 8, 3).message_id == 77
    bot.pin_chat_message(7, 3)
    bot.unpin_chat_message(7)
    bot.unpin_all_chat_messages(7)
    assert [c.method for c in server.calls[-3:]] == ["pinChatMessage", "unpinChatMessage", "unpinAllChatMessages"]


def test_callback_answer_chat_action_and_stickers(server, bot):
    bot.answer_callback_query("cb1", text="Готово", show_alert=True)
    c = sent(server, "answerCallbackQuery")
    assert c.fields["callback_query_id"] == "cb1" and c.fields["show_alert"] == "true" and c.fields["text"] == "Готово"
    bot.send_chat_action(7, "typing")
    assert sent(server, "sendChatAction").fields["action"] == "typing"
    server.reply("sendSticker", message_json(None, sticker={"file_id": "tg:happy", "file_unique_id": "tg:happy", "type": "regular", "width": 512, "height": 512, "is_animated": False, "is_video": False, "emoji": "😊"}))
    assert bot.send_sticker(7, "tg:happy").sticker.emoji == "😊"


def test_chats_members_and_moderation(server, bot):
    server.reply("getChat", {"id": -5, "type": "group", "title": "Чат", "description": "Правила"})
    assert bot.get_chat(-5).title == "Чат"
    server.reply("getChatMember", {"status": "administrator", "user": {"id": 7, "is_bot": False, "first_name": "А"}, "can_delete_messages": True})
    assert bot.get_chat_member(-5, 7).status == "administrator"
    server.reply("getChatMemberCount", 12)
    assert bot.get_chat_member_count(-5) == 12
    server.reply("getChatAdministrators", [{"status": "creator", "user": {"id": 1, "is_bot": False, "first_name": "О"}}])
    assert bot.get_chat_administrators(-5)[0].status == "creator"
    bot.ban_chat_member(-5, 7, until_date=1900000000)
    assert sent(server, "banChatMember").fields["until_date"] == "1900000000"
    bot.unban_chat_member(-5, 7)
    bot.restrict_chat_member(-5, 7, can_send_messages=False)
    assert sent(server, "restrictChatMember").json("permissions") == {"can_send_messages": False}
    bot.promote_chat_member(-5, 7, can_pin_messages=True, can_delete_messages=True)
    p = sent(server, "promoteChatMember")
    assert p.fields["can_pin_messages"] == "true" and "can_change_info" not in p.fields
    bot.set_chat_permissions(-5, types.ChatPermissions(can_send_polls=False))
    assert sent(server, "setChatPermissions").json("permissions") == {"can_send_polls": False}
    bot.set_chat_title(-5, "Новое")
    bot.set_chat_description(-5, "Описание")
    server.reply("exportChatInviteLink", "https://x.example/join/abc")
    assert bot.export_chat_invite_link(-5).endswith("/join/abc")
    bot.leave_chat(-5)
    assert sent(server, "leaveChat").fields["chat_id"] == "-5"


def test_commands_name_description_and_files(server, bot):
    bot.set_my_commands([types.BotCommand("start", "Начать"), types.BotCommand("help", "Справка")])
    assert sent(server, "setMyCommands").json("commands") == [{"command": "start", "description": "Начать"}, {"command": "help", "description": "Справка"}]
    server.reply("getMyCommands", [{"command": "start", "description": "Начать"}])
    assert bot.get_my_commands()[0].command == "start"
    bot.delete_my_commands()
    bot.set_my_name("Имя")
    bot.set_my_description("Описание")
    bot.set_my_short_description("Коротко")
    server.reply("getMyName", {"name": "Имя"})
    assert bot.get_my_name().name == "Имя"
    server.reply("getFile", {"file_id": "f", "file_unique_id": "f", "file_size": 9, "file_path": "2026-10/abc.png"})
    f = bot.get_file("f")
    assert f.file_path == "2026-10/abc.png"
    assert bot.get_file_url("f") == f"{server.url}/file/bot{TOKEN}/2026-10/abc.png"
    assert bot.download_file(f.file_path) == b"FILEDATA:2026-10/abc.png"


def test_get_updates_and_webhooks(server, bot):
    server.reply("getUpdates", [{"update_id": 9, **{"message": message_json("hi")}}])
    ups = bot.get_updates(offset=5, limit=10, long_polling_timeout=0, allowed_updates=["message", "message_reaction"])
    c = sent(server, "getUpdates")
    assert c.fields["offset"] == "5" and c.fields["limit"] == "10" and c.fields["timeout"] == "0"
    assert c.json("allowed_updates") == ["message", "message_reaction"]
    assert ups[0].update_id == 9 and ups[0].message.text == "hi"
    bot.set_webhook("https://bot.example/hook", secret_token="s", drop_pending_updates=True)
    c = sent(server, "setWebhook")
    assert c.fields["url"] == "https://bot.example/hook" and c.fields["secret_token"] == "s" and c.fields["drop_pending_updates"] == "true"
    server.reply("getWebhookInfo", {"url": "https://bot.example/hook", "has_custom_certificate": False, "pending_update_count": 2})
    assert bot.get_webhook_info().pending_update_count == 2
    bot.delete_webhook(drop_pending_updates=True)
    assert sent(server, "deleteWebhook").fields["drop_pending_updates"] == "true"


def test_invoices_balances_and_payouts(server, bot):
    inv = {"invoice_id": 4, "title": "Кофе", "description": "", "currency": "TK", "total_amount": 30, "status": "pending"}
    server.reply("sendInvoice", message_json("🧾 Счёт", invoice=inv))
    m = bot.send_invoice(7, "Кофе", "Чашка", "order-1", amount=30, expires_in=3600,
                         reply_markup=types.InlineKeyboardMarkup().add(types.InlineKeyboardButton("Меню", callback_data="m")))
    c = sent(server, "sendInvoice")
    assert (c.fields["title"], c.fields["payload"], c.fields["amount"], c.fields["expires_in"]) == ("Кофе", "order-1", "30", "3600")
    assert c.json("reply_markup")["inline_keyboard"][0][0]["callback_data"] == "m"
    assert m.content_type == "invoice" and m.invoice.invoice_id == 4 and m.invoice.total_amount == 30

    bot.send_invoice(7, "Набор", prices=[types.LabeledPrice("Кофе", 20), {"label": "Сироп", "amount": 5}])
    assert sent(server, "sendInvoice").json("prices") == [{"label": "Кофе", "amount": 20}, {"label": "Сироп", "amount": 5}]
    assert "amount" not in sent(server, "sendInvoice").fields

    server.reply("getInvoice", {**inv, "status": "paid"})
    assert bot.get_invoice(4).status == "paid"
    assert bot.cancel_invoice(4) is True and bot.refund_payment(4) is True
    assert sent(server, "refundPayment").fields["invoice_id"] == "4"

    server.reply("getMyBalance", {"balance": 90, "infinite": False, "wallet": "owner", "currency": "TK"})
    b = bot.get_my_balance()
    assert (b.balance, b.wallet, b.infinite) == (90, "owner", False)
    server.reply("getUserBalance", {"user_id": 7, "balance": -1, "infinite": True, "currency": "TK"})
    assert bot.get_user_balance(7).infinite is True
    assert bot.send_coins(7, 5, "приз") is True
    assert (sent(server, "sendCoins").fields["amount"], sent(server, "sendCoins").fields["comment"]) == ("5", "приз")
    server.reply("getMyTransactions", [{"id": 1, "type": "payment", "amount": 30, "date": 1,
                                        "user": {"id": 7, "is_bot": False, "first_name": "А"}, "invoice_id": 4}])
    tx = bot.get_my_transactions(limit=10)
    assert tx[0].type == "payment" and tx[0].user.id == 7 and tx[0].invoice_id == 4
    assert sent(server, "getMyTransactions").fields["limit"] == "10"


def test_user_by_username(server, bot):
    server.reply("getUserByUsername", {"id": 9, "is_bot": False, "first_name": "Аня", "username": "Anya", "is_premium": True})
    u = bot.get_user_by_username("@Anya")
    assert sent(server, "getUserByUsername").fields["username"] == "@Anya"
    assert isinstance(u, types.User) and (u.id, u.username, u.is_bot, u.is_premium, u.full_name) == (9, "Anya", False, True, "Аня")

    server.error("getUserByUsername", 400, "Bad Request: user not found")
    with pytest.raises(apihelper.ApiTelegramException) as e:
        bot.get_user_by_username("nobody")
    assert e.value.error_code == 400 and "user not found" in e.value.description
