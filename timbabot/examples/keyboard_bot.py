"""Buttons under a message, a reply keyboard, a checklist and reactions.

    python examples/keyboard_bot.py 123456:TOKEN
"""
import sys

from timbabot import TimbaBot, types
from timbabot.callback_data import CallbackData, CallbackDataFilterAdvanced

bot = TimbaBot(sys.argv[1])
bot.add_custom_filter(CallbackDataFilterAdvanced())
vote = CallbackData("choice", prefix="vote")

bot.set_my_commands([
    types.BotCommand("start", "Начать"),
    types.BotCommand("vote", "Проголосовать кнопками"),
    types.BotCommand("todo", "Список дел"),
    types.BotCommand("keys", "Клавиатура ответов"),
])


@bot.message_handler(commands=["start"])
def start(message):
    bot.send_message(message.chat.id, "Выберите команду в меню слева от поля ввода.")


@bot.message_handler(commands=["vote"])
def ask(message):
    kb = types.InlineKeyboardMarkup()
    kb.row(types.InlineKeyboardButton("👍 Да", callback_data=vote.new(choice="yes")),
           types.InlineKeyboardButton("👎 Нет", callback_data=vote.new(choice="no")))
    bot.send_message(message.chat.id, "Нравится?", reply_markup=kb)


@bot.callback_query_handler(func=None, config=vote.filter())
def voted(call):
    choice = vote.parse(call.data)["choice"]
    bot.answer_callback_query(call.id, "Спасибо!")
    bot.edit_message_text(f"Вы ответили: {choice}", call.message.chat.id, call.message.message_id)


@bot.message_handler(commands=["todo"])
def todo(message):
    bot.send_checklist(message.chat.id, title="На сегодня", tasks=["Купить хлеб", "Написать бота", "Отдохнуть"])


@bot.message_handler(commands=["keys"])
def keys(message):
    kb = types.ReplyKeyboardMarkup(resize_keyboard=True)
    kb.add("Раз", "Два", "Три")
    bot.send_message(message.chat.id, "Нажмите кнопку", reply_markup=kb)


@bot.message_handler(func=lambda m: m.text in ("Раз", "Два", "Три"))
def pressed(message):
    bot.set_message_reaction(message.chat.id, message.message_id, ["🔥"])
    bot.send_message(message.chat.id, f"Вы выбрали {message.text}", reply_markup=types.ReplyKeyboardRemove())


bot.infinity_polling(allowed_updates=["message", "callback_query"])
