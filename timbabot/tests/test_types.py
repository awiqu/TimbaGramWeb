import json

from timbabot import types, util
from conftest import message_json


def test_message_fields_default_to_none_and_content_type_is_found():
    m = types.Message.de_json(message_json("привет"))
    assert m.content_type == "text"
    assert m.text == "привет"
    assert m.photo is None and m.reply_to_message is None and m.poll is None
    assert m.from_user.id == 7 and m.from_user.full_name == "Аня"
    assert m.chat.type == "private"
    assert m.json["text"] == "привет"


def test_a_photo_with_a_caption_and_entities():
    m = types.Message.de_json(message_json(
        None, photo=[{"file_id": "f1", "file_unique_id": "f1", "width": 40, "height": 30, "file_size": 100}],
        caption="смотри", caption_entities=[{"type": "bold", "offset": 0, "length": 6}]))
    assert m.content_type == "photo"
    assert m.photo[-1].file_id == "f1" and m.photo[-1].width == 40
    assert m.caption == "смотри"
    assert m.caption_entities[0].type == "bold"
    assert m.html_caption == "<b>смотри</b>"


def test_an_album_keeps_all_attachments():
    m = types.Message.de_json(message_json(
        None, photo=[{"file_id": "a", "file_unique_id": "a", "width": 1, "height": 1, "file_size": 1}],
        media_group_id="9",
        attachments=[
            {"type": "photo", "photo": [{"file_id": "a", "file_unique_id": "a", "width": 1, "height": 1, "file_size": 1}]},
            {"type": "video", "video": {"file_id": "b", "file_unique_id": "b", "width": 2, "height": 2, "duration": 3, "file_size": 5}},
        ]))
    assert m.media_group_id == "9"
    assert [a.file_id for a in m.attachments] == ["a", "b"]
    assert m.attachments[1].duration == 3


def test_reply_forward_and_service_messages():
    m = types.Message.de_json(message_json("ответ", reply_to_message=message_json("вопрос", message_id=0),
                                           forward_origin={"type": "user", "date": 1, "sender_user": {"id": 3, "is_bot": False, "first_name": "Б"}}))
    assert m.reply_to_message.text == "вопрос"
    assert m.forward_origin.sender_user.id == 3
    joined = types.Message.de_json(message_json(None, new_chat_members=[{"id": 9, "is_bot": True, "first_name": "Bot"}]))
    assert joined.content_type == "new_chat_members" and joined.new_chat_members[0].is_bot


def test_poll_and_poll_answer():
    p = types.Poll.de_json({"id": "5", "question": "Q?", "options": [{"text": "A", "voter_count": 2}, {"text": "B", "voter_count": 0}],
                            "total_voter_count": 2, "is_closed": False, "is_anonymous": False, "type": "quiz",
                            "allows_multiple_answers": False, "correct_option_id": 0})
    assert p.options[0].voter_count == 2 and p.correct_option_id == 0 and p.type == "quiz"
    a = types.PollAnswer.de_json({"poll_id": "5", "user": {"id": 4, "is_bot": False, "first_name": "В"}, "option_ids": [1]})
    assert a.user.id == 4 and a.option_ids == [1] and a.poll_id == "5"


def test_checklist_and_its_service_messages():
    card = message_json(None, message_id=5, checklist={
        "title": "Купить", "tasks": [{"id": 1, "text": "Хлеб"}, {"id": 2, "text": "Молоко", "completed_by_user": {"id": 7, "is_bot": False, "first_name": "Аня"}, "completion_date": 5}],
        "others_can_add_tasks": True, "others_can_mark_tasks_as_done": True})
    m = types.Message.de_json(card)
    assert m.content_type == "checklist" and m.checklist.tasks[1].completed_by_user.id == 7
    done = types.Message.de_json(message_json(None, checklist_tasks_done={"checklist_message": card, "marked_as_done_task_ids": [1]}))
    assert done.content_type == "checklist_tasks_done"
    assert done.checklist_tasks_done.marked_as_done_task_ids == [1]
    assert done.checklist_tasks_done.checklist_message.checklist.title == "Купить"
    added = types.Message.de_json(message_json(None, checklist_tasks_added={"checklist_message": card, "tasks": [{"id": 3, "text": "Сыр"}]}))
    assert added.checklist_tasks_added.tasks[0].text == "Сыр"


def test_update_with_a_callback_query_and_a_reaction():
    u = types.Update.de_json({"update_id": 3, "callback_query": {
        "id": "abc", "from": {"id": 7, "is_bot": False, "first_name": "Аня"}, "message": message_json("кнопки"),
        "chat_instance": "7", "data": "yes"}})
    assert u.update_id == 3 and u.message is None
    assert u.callback_query.data == "yes" and u.callback_query.from_user.id == 7
    assert u.callback_query.message.text == "кнопки"
    r = types.Update.de_json({"update_id": 4, "message_reaction": {
        "chat": {"id": 7, "type": "private"}, "message_id": 1, "user": {"id": 7, "is_bot": False, "first_name": "Аня"}, "date": 1,
        "old_reaction": [], "new_reaction": [{"type": "emoji", "emoji": "🔥"}]}})
    assert r.message_reaction.new_reaction[0].emoji == "🔥"


def test_my_chat_member_update():
    u = types.Update.de_json({"update_id": 1, "my_chat_member": {
        "chat": {"id": -5, "type": "group", "title": "Чат"}, "from": {"id": 7, "is_bot": False, "first_name": "Аня"}, "date": 1,
        "old_chat_member": {"status": "left", "user": {"id": 9, "is_bot": True, "first_name": "B"}},
        "new_chat_member": {"status": "member", "user": {"id": 9, "is_bot": True, "first_name": "B"}}}})
    assert u.my_chat_member.new_chat_member.status == "member" and u.my_chat_member.from_user.id == 7


def test_inline_keyboard_serializes():
    kb = types.InlineKeyboardMarkup(row_width=2)
    kb.add(types.InlineKeyboardButton("Да", callback_data="y"), types.InlineKeyboardButton("Нет", callback_data="n"),
           types.InlineKeyboardButton("Сайт", url="https://x.example"))
    kb.row(types.InlineKeyboardButton("Копия", copy_text="секрет"))
    assert json.loads(kb.to_json()) == {"inline_keyboard": [
        [{"text": "Да", "callback_data": "y"}, {"text": "Нет", "callback_data": "n"}],
        [{"text": "Сайт", "url": "https://x.example"}],
        [{"text": "Копия", "copy_text": {"text": "секрет"}}]]}
    back = types.InlineKeyboardMarkup.de_json(kb.to_json())
    assert back.keyboard[0][1].callback_data == "n"


def test_reply_keyboard_serializes():
    kb = types.ReplyKeyboardMarkup(resize_keyboard=True, one_time_keyboard=True, row_width=2, input_field_placeholder="Выбери")
    kb.add("А", "Б", types.KeyboardButton("В"))
    assert json.loads(kb.to_json()) == {
        "keyboard": [["А", "Б"], [{"text": "В"}]], "resize_keyboard": True, "one_time_keyboard": True, "input_field_placeholder": "Выбери"}
    assert json.loads(types.ReplyKeyboardRemove().to_json()) == {"remove_keyboard": True}
    assert json.loads(types.ForceReply(input_field_placeholder="имя").to_json()) == {"force_reply": True, "input_field_placeholder": "имя"}


def test_input_checklist_and_poll_options():
    c = types.InputChecklist("Дела", ["раз", types.InputChecklistTask(7, "два")], others_can_add_tasks=False)
    assert c.to_dict() == {"title": "Дела", "tasks": [{"id": 1, "text": "раз"}, {"id": 7, "text": "два"}], "others_can_add_tasks": False}
    assert types.InputPollOption("Да").to_dict() == {"text": "Да"}


def test_html_text_from_entities():
    m = types.Message.de_json(message_json("жирный и курсив ссылка & <код>", entities=[
        {"type": "bold", "offset": 0, "length": 6}, {"type": "italic", "offset": 9, "length": 6},
        {"type": "text_link", "offset": 16, "length": 6, "url": "https://a.example/?x=1&y=2"}]))
    assert m.html_text == '<b>жирный</b> и <i>курсив</i> <a href="https://a.example/?x=1&amp;y=2">ссылка</a> &amp; &lt;код&gt;'
    # nested entities close in the right order
    nested = util.apply_html_entities("abcdef", [types.MessageEntity("bold", 0, 6), types.MessageEntity("italic", 0, 3)])
    assert nested == "<b><i>abc</i>def</b>"


def test_util_commands_and_splitting():
    assert util.extract_command("/start@my_bot hi") == "start"
    assert util.extract_command("/start") == "start"
    assert util.extract_command("hello") is None and util.extract_command(None) is None and util.extract_command("/") is None
    assert util.extract_arguments("/start a b") == "a b" and util.extract_arguments("/start") == ""
    long = ("слово " * 1000).strip()
    parts = util.smart_split(long, 100)
    assert all(len(p) <= 100 for p in parts) and "".join(parts).replace(" ", "") == long.replace(" ", "")
    assert util.split_string("abcdef", 4) == ["abcd", "ef"]
    assert json.loads(util.quick_markup({"A": {"callback_data": "a"}, "B": {"url": "https://b.example"}}, row_width=1).to_json())["inline_keyboard"] == [
        [{"text": "A", "callback_data": "a"}], [{"text": "B", "url": "https://b.example"}]]
