# -*- coding: utf-8 -*-
"""Filters for handlers (``telebot.custom_filters``): ``bot.add_custom_filter(...)`` and use them as keyword arguments."""
from abc import ABC
from typing import Union

from . import types


class SimpleCustomFilter(ABC):
    """A filter that answers yes or no for a message: ``@bot.message_handler(is_digit=True)``."""

    key: str = ""

    def check(self, message):
        raise NotImplementedError


class AdvancedCustomFilter(ABC):
    """A filter with a value: ``@bot.message_handler(text_startswith="Hi")``."""

    key: str = ""

    def check(self, message, text):
        raise NotImplementedError


def _text_of(obj) -> str:
    if isinstance(obj, types.CallbackQuery):
        return obj.data or ""
    if isinstance(obj, types.Message):
        return obj.text or obj.caption or ""
    return getattr(obj, "text", "") or ""


class TextMatchFilter(AdvancedCustomFilter):
    """``text="hello"`` — the text is exactly this (a list: any of these); ``text=...`` works for buttons' data, too."""

    key = "text"

    def check(self, message, text):
        value = _text_of(message)
        if isinstance(text, (list, tuple, set)):
            return value in text
        return value == text


class TextContainsFilter(AdvancedCustomFilter):
    """``text_contains=["a", "b"]`` — the text has one of these words in it."""

    key = "text_contains"

    def check(self, message, text):
        value = _text_of(message).lower()
        words = [text] if isinstance(text, str) else list(text)
        return any(w.lower() in value for w in words)


class TextStartsFilter(AdvancedCustomFilter):
    """``text_startswith="Hi"``."""

    key = "text_startswith"

    def check(self, message, text):
        return _text_of(message).startswith(text)


class IsReplyFilter(SimpleCustomFilter):
    """``is_reply=True`` — the message answers another message."""

    key = "is_reply"

    def check(self, message):
        return message.reply_to_message is not None


class ForwardFilter(SimpleCustomFilter):
    """``is_forwarded=True``."""

    key = "is_forwarded"

    def check(self, message):
        return message.forward_origin is not None


class IsDigitFilter(SimpleCustomFilter):
    """``is_digit=True`` — the text is a number."""

    key = "is_digit"

    def check(self, message):
        return _text_of(message).isdigit()


class ChatFilter(AdvancedCustomFilter):
    """``chat_id=[1, -5]`` — the message is from one of these chats."""

    key = "chat_id"

    def check(self, message, text: Union[int, list]):
        chat = message.chat if isinstance(message, types.Message) else message.message.chat
        return chat.id in ([text] if isinstance(text, int) else text)


class StateFilter(AdvancedCustomFilter):
    """``state=MyStates.name`` — the person is in this state (see ``bot.set_state``)."""

    key = "state"

    def __init__(self, bot):
        self.bot = bot

    def check(self, message, text):
        if text == "*":
            return True
        if isinstance(message, types.CallbackQuery):
            chat_id, user_id = message.message.chat.id, message.from_user.id
        else:
            chat_id, user_id = message.chat.id, message.from_user.id
        current = self.bot.get_state(user_id, chat_id)
        if current is None:
            return False
        names = [str(t) for t in (text if isinstance(text, (list, tuple, set)) else [text])]
        return str(current) in names or any(current == t for t in names)


class IsAdminFilter(SimpleCustomFilter):
    """``is_chat_admin=True`` — the sender is an administrator of the group."""

    key = "is_chat_admin"

    def __init__(self, bot):
        self._bot = bot

    def check(self, message):
        if message.chat.type == "private":
            return True
        return self._bot.get_chat_member(message.chat.id, message.from_user.id).status in ("creator", "administrator")
