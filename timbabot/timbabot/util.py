# -*- coding: utf-8 -*-
"""Helpers of pyTelegramBotAPI's ``telebot.util`` that bots use every day."""
import re
import string
import threading
from html import escape as _html_escape
from typing import Callable, List, Optional, Tuple

from . import types

MAX_MESSAGE_LENGTH = 4096

content_type_media = [
    "text", "photo", "video", "document", "audio", "voice", "video_note", "animation", "sticker", "poll", "checklist",
]
content_type_service = [
    "new_chat_members", "left_chat_member", "checklist_tasks_done", "checklist_tasks_added",
]
update_types = [
    "message", "edited_message", "channel_post", "edited_channel_post", "callback_query", "poll", "poll_answer",
    "my_chat_member", "chat_member", "message_reaction",
]
all_updates = list(update_types)


def extract_command(text: Optional[str]) -> Optional[str]:
    """``"/start@my_bot hello"`` -> ``"start"``; ``None`` when the text is not a command."""
    if not text:
        return None
    first = text.split()[0] if text.split() else ""
    return first.split("@")[0][1:] if first.startswith("/") and len(first) > 1 else None


def extract_arguments(text: Optional[str]) -> Optional[str]:
    """``"/start payload more"`` -> ``"payload more"``."""
    if not text:
        return None
    m = re.match(r"^/\S+\s+(.+)$", text, re.DOTALL)
    return m.group(1) if m else ""


def is_command(text: Optional[str]) -> bool:
    return bool(text) and text.startswith("/")  # type: ignore[union-attr]


def split_string(text: str, chars_per_string: int = MAX_MESSAGE_LENGTH) -> List[str]:
    """Cuts a long text into messages."""
    return [text[i:i + chars_per_string] for i in range(0, len(text), chars_per_string)]


def smart_split(text: str, chars_per_string: int = MAX_MESSAGE_LENGTH) -> List[str]:
    """Cuts a long text into messages at line ends, sentences or spaces when it can."""
    parts = []
    while len(text) > chars_per_string:
        cut = max(text.rfind(sep, 0, chars_per_string) for sep in ("\n", ". ", " "))
        cut = chars_per_string if cut <= 0 else cut + 1
        parts.append(text[:cut])
        text = text[cut:]
    if text:
        parts.append(text)
    return parts


def escape(text: str) -> str:
    """Characters of HTML that must not be taken for tags."""
    return _html_escape(text, quote=False)


def antiflood(function: Callable, *args, **kwargs):
    """Calls a function; waits and repeats when the server says «too many requests»."""
    import time
    from .apihelper import ApiTelegramException

    while True:
        try:
            return function(*args, **kwargs)
        except ApiTelegramException as e:
            if e.error_code != 429:
                raise
            time.sleep(e.parameters.get("retry_after", 1))


def quick_markup(values: dict, row_width: int = 2) -> types.InlineKeyboardMarkup:
    """
    Buttons from a dict: ``{"text": {"callback_data": "x"}}`` or ``{"text": {"url": "https://…"}}``::

        markup = quick_markup({"Yes": {"callback_data": "yes"}, "Docs": {"url": "https://example.com"}}, row_width=2)
    """
    markup = types.InlineKeyboardMarkup(row_width=row_width)
    buttons = [types.InlineKeyboardButton(text=text, **kwargs) for text, kwargs in values.items()]
    markup.add(*buttons)
    return markup


def generate_random_token(length: int = 12) -> str:
    import random
    return "".join(random.choice(string.ascii_letters + string.digits) for _ in range(length))


def user_link(user: types.User, include_id: bool = False) -> str:
    """A mention of a person as HTML: ``<a href="/u/name">Name</a>``."""
    name = escape(user.full_name)
    link = f'<a href="/u/{user.username}">{name}</a>' if user.username else name
    return f"{link} (<pre>{user.id}</pre>)" if include_id else link


def apply_html_entities(text: str, entities: Optional[List[types.MessageEntity]]) -> str:
    """The text with ``bold``, ``italic``… entities written as HTML tags."""
    if not entities:
        return escape(text)
    tags = {
        "bold": ("<b>", "</b>"),
        "italic": ("<i>", "</i>"),
        "strikethrough": ("<s>", "</s>"),
        "spoiler": ("<tg-spoiler>", "</tg-spoiler>"),
        "code": ("<code>", "</code>"),
        "pre": ("<pre>", "</pre>"),
        "blockquote": ("<blockquote>", "</blockquote>"),
    }
    events: List[Tuple[int, int, int, str]] = []  # position, 0 = closes / 1 = opens, order, tag
    for i, e in enumerate(entities):
        if e.type in tags:
            o, c = tags[e.type]
        elif e.type == "text_link" and e.url:
            o, c = f'<a href="{_html_escape(e.url)}">', "</a>"
        else:
            continue
        events.append((e.offset, 1, -e.length * 1000 + i, o))
        events.append((e.offset + e.length, 0, -i, c))
    events.sort(key=lambda ev: (ev[0], ev[1], ev[2]))
    out = []
    last = 0
    for pos, _kind, _order, tag in events:
        out.append(escape(text[last:pos]))
        out.append(tag)
        last = pos
    out.append(escape(text[last:]))
    return "".join(out)


def guess_extension(data: bytes) -> str:
    """The extension of a file by its first bytes (so that a photo sent as bytes is a photo)."""
    head = data[:16]
    if head.startswith(b"\x89PNG"):
        return ".png"
    if head.startswith(b"\xff\xd8"):
        return ".jpg"
    if head.startswith(b"GIF8"):
        return ".gif"
    if head[:4] == b"RIFF" and data[8:12] == b"WEBP":
        return ".webp"
    if data[4:8] == b"ftyp":
        return ".mp4"
    if head.startswith(b"OggS"):
        return ".ogg"
    if head.startswith(b"ID3") or head[:2] == b"\xff\xfb":
        return ".mp3"
    return ""


class CustomRequestResponse:  # kept for source compatibility with telebot code that mocks responses
    def __init__(self, json_text, status_code=200, reason=""):
        self.json_text = json_text
        self.status_code = status_code
        self.reason = reason
        self.text = json_text

    def json(self):
        import json
        return json.loads(self.json_text)


class WorkerThread(threading.Thread):
    """A thread that runs the functions put in its queue (handlers, when ``threaded=True``)."""

    def __init__(self, queue, name=None):
        super().__init__(name=name, daemon=True)
        self.queue = queue
        self.exception_info = None
        self._running = True

    def run(self):
        while self._running:
            try:
                task, args, kwargs = self.queue.get(timeout=0.25)
            except Exception:  # noqa: BLE001 - queue.Empty
                continue
            try:
                task(*args, **kwargs)
            except Exception as e:  # noqa: BLE001
                self.exception_info = e
            finally:
                self.queue.task_done()

    def stop(self):
        self._running = False
