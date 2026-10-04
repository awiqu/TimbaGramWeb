import threading
import time

import pytest

import timbabot
from timbabot import types
from timbabot.callback_data import CallbackData, CallbackDataFilterAdvanced
from timbabot.custom_filters import AdvancedCustomFilter, SimpleCustomFilter
from timbabot.handler_backends import BaseMiddleware, CancelUpdate, State, StatesGroup
from conftest import TOKEN, message_json, update_json


def feed(bot, *updates):
    bot.process_new_updates([types.Update.de_json(u) for u in updates])


def msg(text, uid=1, chat=7, **kw):
    return update_json(uid, message=message_json(text, chat_id=chat, **kw))


def test_commands_regexp_and_func_pick_the_first_handler_that_fits(bot):
    seen = []

    @bot.message_handler(commands=["start", "help"])
    def cmd(m):
        seen.append(("cmd", m.text))

    @bot.message_handler(regexp=r"^\d+$")
    def digits(m):
        seen.append(("digits", m.text))

    @bot.message_handler(func=lambda m: "кот" in (m.text or ""))
    def cat(m):
        seen.append(("cat", m.text))

    @bot.message_handler(func=lambda m: True)
    def rest(m):
        seen.append(("rest", m.text))

    feed(bot, msg("/start", 1), msg("/help@my_bot x", 2), msg("123", 3), msg("мой кот", 4), msg("что-то", 5), msg("/start кот", 6))
    assert seen == [("cmd", "/start"), ("cmd", "/help@my_bot x"), ("digits", "123"), ("cat", "мой кот"), ("rest", "что-то"), ("cmd", "/start кот")]
    assert bot.last_update_id == 6


def test_content_types_and_chat_types(bot):
    seen = []

    @bot.message_handler(content_types=["photo"])
    def photo(m):
        seen.append("photo")

    @bot.message_handler(chat_types=["group", "supergroup"], commands=["ping"])
    def group_ping(m):
        seen.append("group ping")

    @bot.message_handler(commands=["ping"])
    def ping(m):
        seen.append("ping")

    @bot.message_handler(content_types=["text", "new_chat_members"], func=lambda m: m.content_type == "new_chat_members")
    def joined(m):
        seen.append("joined")

    photo_msg = message_json(None, photo=[{"file_id": "f", "file_unique_id": "f", "width": 1, "height": 1, "file_size": 1}])
    feed(bot, update_json(1, message=photo_msg), msg("/ping", 2), msg("/ping", 3, chat=-5),
         update_json(4, message=message_json(None, new_chat_members=[{"id": 9, "is_bot": True, "first_name": "B"}])))
    assert seen == ["photo", "ping", "group ping", "joined"]


def test_other_update_kinds_have_their_own_handlers(bot):
    seen = []

    @bot.callback_query_handler(func=lambda c: c.data.startswith("yes"))
    def cb(call):
        seen.append(("cb", call.data, call.from_user.id))

    @bot.edited_message_handler(func=lambda m: True)
    def edited(m):
        seen.append(("edited", m.text))

    @bot.channel_post_handler(func=lambda m: True)
    def post(m):
        seen.append(("post", m.text))

    @bot.poll_handler(func=lambda p: True)
    def poll(p):
        seen.append(("poll", p.id))

    @bot.poll_answer_handler(func=lambda a: True)
    def answer(a):
        seen.append(("answer", a.user.id, a.option_ids))

    @bot.my_chat_member_handler(func=lambda u: True)
    def member(u):
        seen.append(("member", u.new_chat_member.status))

    @bot.message_reaction_handler(func=lambda r: True)
    def reaction(r):
        seen.append(("reaction", r.new_reaction[0].emoji))

    user = {"id": 7, "is_bot": False, "first_name": "А"}
    feed(
        bot,
        update_json(1, callback_query={"id": "c", "from": user, "message": message_json("x"), "chat_instance": "7", "data": "yes:1"}),
        update_json(2, callback_query={"id": "c", "from": user, "message": message_json("x"), "chat_instance": "7", "data": "no"}),
        update_json(3, edited_message=message_json("исправил")),
        update_json(4, channel_post=message_json("новость", chat_id=-3)),
        update_json(5, poll={"id": "p", "question": "Q", "options": [], "total_voter_count": 0, "is_closed": False, "is_anonymous": True, "type": "regular", "allows_multiple_answers": False}),
        update_json(6, poll_answer={"poll_id": "p", "user": user, "option_ids": [1]}),
        update_json(7, my_chat_member={"chat": {"id": 7, "type": "private"}, "from": user, "date": 1, "old_chat_member": {"status": "member", "user": user}, "new_chat_member": {"status": "kicked", "user": user}}),
        update_json(8, message_reaction={"chat": {"id": 7, "type": "private"}, "message_id": 1, "user": user, "date": 1, "old_reaction": [], "new_reaction": [{"type": "emoji", "emoji": "🔥"}]}),
    )
    # the kinds run in a fixed order: edits and posts first, then buttons, polls, members, reactions
    assert seen == [("edited", "исправил"), ("post", "новость"), ("cb", "yes:1", 7), ("poll", "p"), ("answer", 7, [1]), ("member", "kicked"), ("reaction", "🔥")]


def test_next_step_handlers_take_the_next_message_of_the_chat(bot, server):
    server.reply("sendMessage", message_json("ok"))
    seen = []

    @bot.message_handler(commands=["name"])
    def ask(m):
        sent = bot.send_message(m.chat.id, "Как вас зовут?")
        bot.register_next_step_handler(sent, got_name, "extra", key="v")

    def got_name(m, extra, key):
        seen.append(("name", m.text, extra, key))
        bot.register_next_step_handler(m, got_age)

    def got_age(m):
        seen.append(("age", m.text))

    @bot.message_handler(func=lambda m: True)
    def other(m):
        seen.append(("other", m.text))

    # like pyTelegramBotAPI, a next step takes the messages of the following batches
    for i, m in enumerate(["/name", "Аня", "30", "потом"], 1):
        feed(bot, msg(m, i))
    feed(bot, msg("ещё", 5, chat=8))
    assert seen == [("name", "Аня", "extra", "v"), ("age", "30"), ("other", "потом"), ("other", "ещё")]
    bot.register_next_step_handler_by_chat_id(7, got_age)
    bot.clear_step_handler_by_chat_id(7)
    feed(bot, msg("после", 6))
    assert seen[-1] == ("other", "после")


def test_register_for_reply(bot):
    seen = []
    bot.register_for_reply_by_message_id(50, lambda m: seen.append(m.text))
    feed(bot, update_json(1, message=message_json("ответ", reply_to_message=message_json("вопрос", message_id=50))))
    feed(bot, update_json(2, message=message_json("ещё ответ", reply_to_message=message_json("вопрос", message_id=50))))
    assert seen == ["ответ"]


def test_custom_filters_and_callback_data(bot):
    seen = []

    class Even(SimpleCustomFilter):
        key = "is_even"

        def check(self, message):
            return message.text.isdigit() and int(message.text) % 2 == 0

    class Prefix(AdvancedCustomFilter):
        key = "begins"

        def check(self, message, text):
            return message.text.startswith(text)

    bot.add_custom_filter(Even())
    bot.add_custom_filter(Prefix())
    bot.add_custom_filter(CallbackDataFilterAdvanced())

    @bot.message_handler(is_even=True)
    def even(m):
        seen.append("even")

    @bot.message_handler(begins="Привет", text_contains=["мир"])
    def hello(m):
        seen.append("hello")

    @bot.message_handler(text_startswith="!", is_digit=False)
    def bang(m):
        seen.append("bang")

    item = CallbackData("id", "action", prefix="item")
    assert item.new(id=5, action="buy") == "item:5:buy"
    assert item.parse("item:5:buy") == {"@": "item", "id": "5", "action": "buy"}

    @bot.callback_query_handler(func=None, config=item.filter(action="buy"))
    def buy(call):
        seen.append(("buy", item.parse(call.data)["id"]))

    user = {"id": 7, "is_bot": False, "first_name": "А"}
    cq = lambda i, data: update_json(i, callback_query={"id": "c", "from": user, "message": message_json("x"), "chat_instance": "7", "data": data})
    feed(bot, msg("4", 1), msg("5", 2), msg("Привет, мир", 3), msg("!x", 4), cq(5, "item:9:buy"), cq(6, "item:9:sell"), cq(7, "other"))
    assert seen == ["even", "hello", "bang", ("buy", "9")]
    with pytest.raises(ValueError):
        item.new(id=1)
    with pytest.raises(ValueError):
        item.filter(nope=1)


def test_unknown_filter_does_not_crash_the_other_handlers(bot):
    seen = []
    bot.message_handler(nonexistent=True)(lambda m: seen.append("never"))
    bot.message_handler(func=lambda m: True)(lambda m: seen.append("ok"))
    feed(bot, msg("x", 1))
    assert seen == ["ok"]


def test_pass_bot_and_register_helpers(bot):
    seen = []
    bot.register_message_handler(lambda m, b: seen.append((m.text, b is bot)), commands=["x"], pass_bot=True)
    bot.register_callback_query_handler(lambda c: seen.append("cb"), func=lambda c: True)
    feed(bot, msg("/x", 1))
    assert seen == [("/x", True)]


def test_middleware_runs_before_handlers(bot):
    seen = []

    @bot.middleware_handler(update_types=["message"])
    def before(bot_instance, message):
        seen.append(("mw", message.text))
        message.text = message.text.upper()

    @bot.message_handler(func=lambda m: True)
    def handler(m):
        seen.append(("h", m.text))

    feed(bot, msg("abc", 1))
    assert seen == [("mw", "abc"), ("h", "ABC")]


def test_class_middleware_can_cancel_and_sees_errors(server):
    bot = timbabot.TimbaBot(TOKEN, base_url=server.url, threaded=False, use_class_middlewares=True)
    log = []

    class Guard(BaseMiddleware):
        def __init__(self):
            super().__init__()
            self.update_types = ["message"]

        def pre_process(self, message, data):
            log.append("pre")
            data["x"] = 1
            if message.text == "spam":
                return CancelUpdate()

        def post_process(self, message, data, exception):
            log.append(("post", data["x"], type(exception).__name__ if exception else None))

    bot.setup_middleware(Guard())

    @bot.message_handler(func=lambda m: True)
    def handler(m):
        log.append("handler")
        if m.text == "boom":
            raise RuntimeError("boom")

    feed(bot, msg("ok", 1), msg("spam", 2), msg("boom", 3))
    assert log == ["pre", "handler", ("post", 1, None), "pre", "pre", "handler", ("post", 1, "RuntimeError")]


def test_a_failing_handler_is_logged_and_does_not_stop_the_others(bot, caplog):
    seen = []

    @bot.message_handler(commands=["a"])
    def broken(m):
        raise RuntimeError("oops")

    bot.message_handler(commands=["b"])(lambda m: seen.append("b"))
    with caplog.at_level("ERROR", logger="timbabot"):
        feed(bot, msg("/a", 1), msg("/b", 2))
    assert seen == ["b"] and "failed" in caplog.text

    class Handler:
        def handle(self, e):
            seen.append(f"handled {e}")
            return True

    bot.exception_handler = Handler()
    feed(bot, msg("/a", 3))
    assert seen[-1] == "handled oops"


def test_states_and_data(bot):
    class Form(StatesGroup):
        name = State()
        age = State()

    assert str(Form.name) == "Form:name"
    seen = []

    @bot.message_handler(commands=["form"])
    def start(m):
        bot.set_state(m.from_user.id, Form.name, m.chat.id)

    @bot.message_handler(state=Form.name)
    def name(m):
        with bot.retrieve_data(m.from_user.id, m.chat.id) as data:
            data["name"] = m.text
        bot.set_state(m.from_user.id, Form.age, m.chat.id)

    @bot.message_handler(state=Form.age)
    def age(m):
        with bot.retrieve_data(m.from_user.id, m.chat.id) as data:
            seen.append((data["name"], m.text))
        bot.delete_state(m.from_user.id, m.chat.id)

    @bot.message_handler(func=lambda m: True)
    def rest(m):
        seen.append(("rest", m.text))

    feed(bot, msg("/form", 1), msg("Аня", 2), msg("30", 3), msg("после", 4))
    assert seen == [("Аня", "30"), ("rest", "после")]
    assert bot.get_state(7, 7) is None
    bot.add_data(7, 7, x=1)
    with bot.retrieve_data(7, 7) as d:
        assert d == {"x": 1}
    bot.reset_data(7, 7)
    with bot.retrieve_data(7) as d:
        assert d == {}


def test_threaded_handlers_run_in_worker_threads(server):
    bot = timbabot.TimbaBot(TOKEN, base_url=server.url, threaded=True, num_threads=2)
    done = threading.Event()
    names = []

    @bot.message_handler(func=lambda m: True)
    def handler(m):
        names.append(threading.current_thread().name)
        done.set()

    feed(bot, msg("x", 1))
    assert done.wait(2)
    assert names[0] != threading.current_thread().name
    bot.stop_bot()


def test_update_listener_sees_every_batch(bot):
    batches = []
    bot.set_update_listener(lambda messages: batches.append([m.text for m in messages]))
    feed(bot, msg("a", 1), msg("b", 2))
    assert batches == [["a", "b"]]


def run_polling_until(bot, condition, **kw):
    t = threading.Thread(target=lambda: bot.polling(**kw), daemon=True)
    t.start()
    end = time.time() + 5
    while not condition() and time.time() < end:
        time.sleep(0.01)
    bot.stop_polling()
    t.join(5)
    assert not t.is_alive()


def test_polling_confirms_updates_with_offsets_and_stops(server, bot):
    batches = [[{"update_id": 10, "message": message_json("a")}, {"update_id": 11, "message": message_json("b")}], [{"update_id": 12, "message": message_json("c")}]]
    server.replies["getUpdates"] = {"ok": True, "result": []}
    for b in batches:
        server.reply_once("getUpdates", b)
    seen = []
    bot.message_handler(func=lambda m: True)(lambda m: seen.append(m.text))
    run_polling_until(bot, lambda: len(seen) == 3, long_polling_timeout=0, allowed_updates=["message"])
    assert seen == ["a", "b", "c"]
    offsets = [c.fields.get("offset") for c in server.calls_of("getUpdates")]
    assert offsets[:3] == ["1", "12", "13"]
    assert server.calls_of("getUpdates")[0].json("allowed_updates") == ["message"]


def test_polling_stops_on_a_wrong_token_and_survives_errors_when_non_stop(server, bot):
    server.error("getUpdates", 401, "Unauthorized")
    with pytest.raises(timbabot.ApiTelegramException) as e:
        bot.polling(long_polling_timeout=0)
    assert e.value.error_code == 401

    server.replies.pop("getUpdates")
    server.reply_once("getUpdates", ok=False, error_code=500, description="oops")
    server.reply_once("getUpdates", [{"update_id": 1, "message": message_json("x")}])
    server.reply("getUpdates", [])
    seen = []
    bot.message_handler(func=lambda m: True)(lambda m: seen.append(m.text))
    # the loop waits 2 s after a failure: shorten it by using the stop event wait
    run_polling_until(bot, lambda: seen, non_stop=True, long_polling_timeout=0)
    assert seen == ["x"]


def test_skip_pending_forgets_the_old_updates(server, bot):
    server.reply_once("getUpdates", [{"update_id": 5, "message": message_json("old")}])
    server.reply_once("getUpdates", [{"update_id": 5, "message": message_json("old")}])
    server.reply("getUpdates", [])
    bot.skip_updates()
    assert bot.last_update_id == 5
    assert server.calls_of("getUpdates")[-1].fields["offset"] == "6"


def test_successful_payment_has_its_own_content_type(bot):
    seen = []

    @bot.message_handler(content_types=["successful_payment"])
    def paid(m):
        seen.append((m.successful_payment.invoice_payload, m.successful_payment.total_amount, m.reply_to_message.message_id))

    payment = message_json(None, message_id=9, successful_payment={"currency": "TK", "total_amount": 30, "invoice_id": 4, "invoice_payload": "order-1"},
                           reply_to_message=message_json("🧾 Счёт", message_id=8))
    feed(bot, update_json(1, message=payment))
    assert seen == [("order-1", 30, 8)]
