import asyncio

import pytest

from timbabot import types
from timbabot.async_timbabot import AsyncTimbaBot
from conftest import TOKEN, message_json, update_json


def run(coro):
    return asyncio.run(coro)


def test_api_methods_are_awaited(server):
    bot = AsyncTimbaBot(TOKEN, base_url=server.url)
    server.reply("sendMessage", message_json("ok"))

    async def go():
        m = await bot.send_message(7, "привет")
        me_reply = {"id": 5, "is_bot": True, "first_name": "Б", "username": "my_bot"}
        server.reply("getMe", me_reply)
        me = await bot.get_me()
        return m, me

    m, me = run(go())
    assert m.text == "ok" and me.username == "my_bot"
    assert server.last("sendMessage").fields["text"] == "привет"


def test_async_handlers_and_next_step(server):
    bot = AsyncTimbaBot(TOKEN, base_url=server.url)
    server.reply("sendMessage", message_json("ok"))
    seen = []

    @bot.message_handler(commands=["ask"])
    async def ask(m):
        sent = await bot.reply_to(m, "Как зовут?")
        bot.register_next_step_handler(sent, answer, key=1)

    async def answer(m, key):
        seen.append(("answer", m.text, key))

    @bot.message_handler(func=lambda m: True)
    async def rest(m):
        seen.append(("rest", m.text))

    async def go():
        for i, text in enumerate(["/ask", "Аня", "потом"], 1):
            bot.process_new_updates([types.Update.de_json(update_json(i, message=message_json(text)))])
            await asyncio.sleep(0.1)

    run(go())
    assert seen == [("answer", "Аня", 1), ("rest", "потом")]


def test_async_polling_stops(server):
    bot = AsyncTimbaBot(TOKEN, base_url=server.url)
    server.reply_once("getUpdates", [{"update_id": 3, "message": message_json("a")}])
    server.reply("getUpdates", [])
    seen = []

    @bot.message_handler(func=lambda m: True)
    async def handler(m):
        seen.append(m.text)
        bot.stop_polling()

    run(asyncio.wait_for(bot.polling(long_polling_timeout=0), 5))
    assert seen == ["a"]
