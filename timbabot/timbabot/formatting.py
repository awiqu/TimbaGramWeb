# -*- coding: utf-8 -*-
"""Helpers that write text with markup (``telebot.formatting``): ``hbold("x")`` -> ``<b>x</b>`` for ``parse_mode="HTML"``."""
import re
from html import escape as _escape
from typing import Optional

_MD_SPECIAL = re.compile(r"([_*\[\]()~`>#+\-=|{}.!\\])")


def escape_html(content: str) -> str:
    return _escape(str(content), quote=False)


def escape_markdown(content: str) -> str:
    """Characters of MarkdownV2 that must be escaped."""
    return _MD_SPECIAL.sub(r"\\\1", str(content))


def _h(tag: str, content: str, escape: Optional[bool] = True, attrs: str = "") -> str:
    return f"<{tag}{attrs}>{escape_html(content) if escape else content}</{tag}>"


def hbold(content: str, escape: Optional[bool] = True) -> str:
    return _h("b", content, escape)


def hitalic(content: str, escape: Optional[bool] = True) -> str:
    return _h("i", content, escape)


def hunderline(content: str, escape: Optional[bool] = True) -> str:
    return _h("u", content, escape)


def hstrikethrough(content: str, escape: Optional[bool] = True) -> str:
    return _h("s", content, escape)


def hspoiler(content: str, escape: Optional[bool] = True) -> str:
    return _h("tg-spoiler", content, escape)


def hcode(content: str, escape: Optional[bool] = True) -> str:
    return _h("code", content, escape)


def hpre(content: str, escape: Optional[bool] = True, language: str = "") -> str:
    inner = escape_html(content) if escape else content
    return f'<pre><code class="language-{language}">{inner}</code></pre>' if language else f"<pre>{inner}</pre>"


def hquote(content: str, escape: Optional[bool] = True) -> str:
    return _h("blockquote", content, escape)


def hlink(content: str, url: str, escape: Optional[bool] = True) -> str:
    return f'<a href="{_escape(url)}">{escape_html(content) if escape else content}</a>'


def mbold(content: str, escape: Optional[bool] = True) -> str:
    return f"*{escape_markdown(content) if escape else content}*"


def mitalic(content: str, escape: Optional[bool] = True) -> str:
    return f"_{escape_markdown(content) if escape else content}_"


def mstrikethrough(content: str, escape: Optional[bool] = True) -> str:
    return f"~{escape_markdown(content) if escape else content}~"


def mspoiler(content: str, escape: Optional[bool] = True) -> str:
    return f"||{escape_markdown(content) if escape else content}||"


def mcode(content: str, escape: Optional[bool] = True) -> str:
    return f"`{escape_markdown(content) if escape else content}`"


def mpre(content: str, escape: Optional[bool] = True, language: str = "") -> str:
    return f"```{language}\n{escape_markdown(content) if escape else content}\n```"


def mlink(content: str, url: str, escape: Optional[bool] = True) -> str:
    return f"[{escape_markdown(content) if escape else content}]({url})"
