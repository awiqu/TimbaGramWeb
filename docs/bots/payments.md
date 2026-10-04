# Оплата в ТК

Вместо платежей Telegram здесь есть счета в **ТимбаКоинах**. Бот выставляет счёт, человек нажимает «Оплатить», бот получает сообщение об успешной оплате.

## Касса бота

Деньги бота лежат в его **кассе**: платежи приходят в неё, а возвраты и выплаты уходят из неё. На странице бота в [менеджере](/bots/manager#касса-бота) кассу можно заменить на баланс создателя. Комиссия мессенджера по умолчанию 0%, администратор может её изменить.

## Счёт

```python
bot.send_invoice(
    message.chat.id,
    title="Кофе",                       # до 32 знаков
    description="Чашка кофе с собой",   # до 255 знаков
    payload=f"coffee:{message.from_user.id}",   # до 128 знаков, придёт вам обратно
    amount=30,                          # в ТК, максимум по умолчанию 100 000
)
```

Можно передать `prices=[types.LabeledPrice("Кофе", 25), types.LabeledPrice("Сироп", 5)]`: сумма сложится. `expires_in` (секунды) задаёт срок счёта; без него счёт действует 7 дней. Деньги не списываются, пока человек не нажмёт «Оплатить».

## Оплата

```python
@bot.message_handler(content_types=["successful_payment"])
def paid(message):
    pay = message.successful_payment
    bot.send_message(message.chat.id, f"Оплачено {pay.total_amount} ТК ({pay.invoice_payload})")
```

Выдавайте товар именно здесь, по `invoice_payload`.

## Управление

| Метод | Что делает |
| --- | --- |
| `get_invoice(invoice_id)` | Состояние счёта |
| `cancel_invoice(invoice_id)` | Отменить неоплаченный счёт |
| `refund_payment(invoice_id)` | Вернуть деньги плательщику из кассы |
| `get_my_balance()` | Касса бота: `balance`, `wallet`, `infinite` |
| `get_user_balance(user_id)` | Баланс человека, который знаком боту |
| `send_coins(user_id, amount, comment)` | Выплата из кассы (приз, возврат). Человек получает уведомление |
| `get_my_transactions(offset, limit)` | Журнал кассы, новые сверху, до 100 за раз |

`infinite=True` у баланса означает неограниченный баланс (так бывает у администратора).

## Пример

Готовый магазин: [`examples/shop_bot.py`](/bots/examples#shop-bot).

::: tip Безопасность
Проверяйте `payload` и сумму при получении `successful_payment`, а не доверяйте тексту сообщения. Лимит `send_coins` ограничивается балансом кассы.
:::
