"""The same thing @testbot does: a text becomes a poll (every line is an option; the first line is the question).

    python examples/poll_bot.py 123456:TOKEN
"""
import sys

from timbabot import TimbaBot

bot = TimbaBot(sys.argv[1])
bot.set_my_commands([])


@bot.message_handler(content_types=["text"])
def make_poll(message):
    lines = [l.strip() for l in message.text.splitlines() if l.strip()]
    if len(lines) < 3:
        return bot.reply_to(message, "Напишите вопрос и минимум два варианта, каждый с новой строки.")
    bot.send_poll(message.chat.id, lines[0], lines[1:11], is_anonymous=False)


bot.infinity_polling()
