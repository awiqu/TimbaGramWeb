"""The simplest bot: answers /start and /help, repeats everything else.

    export TIMBAGRAM_URL=https://your-timbagram.example
    python examples/echo_bot.py 123456:TOKEN
"""
import sys

from timbabot import TimbaBot

bot = TimbaBot(sys.argv[1])


@bot.message_handler(commands=["start", "help"])
def welcome(message):
    bot.reply_to(message, "Привет! Я повторяю всё, что ты пишешь.")


@bot.message_handler(func=lambda m: True)
def echo(message):
    bot.reply_to(message, message.text)


bot.infinity_polling()
