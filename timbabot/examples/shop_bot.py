"""A tiny shop paid in ТК: an invoice, the payment, a refund and a prize from the bot's till.

The money of the bot is its till (Настройки → Расширенные настройки → Боты → страница бота): payments arrive there, refunds and payouts leave it.
On the same page you may make the till your own balance instead.

    python examples/shop_bot.py 123456:TOKEN
"""
import sys

from timbabot import TimbaBot, types

bot = TimbaBot(sys.argv[1])
bot.set_my_commands([
    types.BotCommand("buy", "Купить кофе за 30 ТК"),
    types.BotCommand("balance", "Мой баланс и касса бота"),
    types.BotCommand("lucky", "Подарок 5 ТК из кассы"),
])


@bot.message_handler(commands=["buy"])
def buy(message):
    # the person gets the button «Оплатить»; nothing is taken until they press it
    bot.send_invoice(message.chat.id, title="Кофе", description="Чашка кофе с собой", payload=f"coffee:{message.from_user.id}", amount=30)


@bot.message_handler(content_types=["successful_payment"])
def paid(message):
    pay = message.successful_payment
    bot.send_message(message.chat.id, f"Спасибо! Оплачено {pay.total_amount} ТК ({pay.invoice_payload}).")


@bot.message_handler(commands=["balance"])
def balance(message):
    mine = bot.get_user_balance(message.from_user.id)
    till = bot.get_my_balance()
    shown = "∞" if mine.infinite else mine.balance
    bot.send_message(message.chat.id, f"У вас {shown} ТК. В кассе бота {till.balance} ТК.")


@bot.message_handler(commands=["lucky"])
def lucky(message):
    try:
        bot.send_coins(message.from_user.id, 5, "Подарок от бота")
    except Exception as e:  # not enough in the till, payments switched off, …
        bot.send_message(message.chat.id, f"Не получилось: {e}")


bot.infinity_polling(allowed_updates=["message", "callback_query"])
