# -*- coding: utf-8 -*-
"""
timbabot — a Python library for the TimbaGram Bot API, written the way pyTelegramBotAPI is::

    import timbabot

    bot = timbabot.TimbaBot("123456:TOKEN")

    @bot.message_handler(commands=["start", "help"])
    def send_welcome(message):
        bot.reply_to(message, "Привет!")

    @bot.message_handler(func=lambda m: True)
    def echo_all(message):
        bot.reply_to(message, message.text)

    bot.infinity_polling()

``TeleBot`` is another name of ``TimbaBot``, and the modules are named like telebot's, so most Telegram bots
run after changing the import (``import timbabot as telebot``).
"""
import datetime
import logging
import queue
import re
import threading
import time
from concurrent.futures import ThreadPoolExecutor
from typing import Any, Callable, Dict, List, Optional, Union

from . import apihelper, custom_filters, types, util
from .handler_backends import (
    BaseMiddleware,
    CancelUpdate,
    ContextStateStorage,
    HandlerBackend,
    SkipHandler,
    State,
    StateMemoryStorage,
    StatesGroup,
)

__version__ = "1.0.0"

logger = logging.getLogger("timbabot")

ChatId = Union[int, str]
Markup = Union[types.InlineKeyboardMarkup, types.ReplyKeyboardMarkup, types.ReplyKeyboardRemove, types.ForceReply, dict]

_UPDATE_KINDS = (
    "message", "edited_message", "channel_post", "edited_channel_post", "callback_query", "poll", "poll_answer",
    "my_chat_member", "chat_member", "message_reaction",
)

#: the default of «allowed_updates»: everything but reactions and member changes, as in Telegram
DEFAULT_UPDATES = [k for k in _UPDATE_KINDS if k not in ("chat_member", "message_reaction")]


def _timestamp(value) -> Optional[int]:
    if value is None:
        return None
    if isinstance(value, datetime.datetime):
        return int(value.timestamp())
    if isinstance(value, datetime.timedelta):
        return int(time.time() + value.total_seconds())
    return int(value)


def _entities(entities):
    return types.MessageEntity.to_list_of_dicts(entities) if entities else None


class TimbaBot:
    """
    A bot. ``token`` is on the page of the bot in Settings → Расширенные настройки → Боты. The server address is fixed in ``apihelper.API_URL``.

    ``parse_mode`` — ``None`` (TimbaGram's own markup: ``**bold**``, ``__italic__``, ``~~strike~~``, ``\\`code\\```,
    ``||spoiler||``, ``[text](url)``), ``"HTML"``, ``"Markdown"`` or ``"MarkdownV2"`` — is the default of every send.
    ``threaded`` runs handlers in ``num_threads`` threads; otherwise one after another in the polling thread.
    """

    def __init__(
        self,
        token: str,
        parse_mode: Optional[str] = None,
        threaded: bool = True,
        skip_pending: bool = False,
        num_threads: int = 2,
        next_step_backend: Optional[HandlerBackend] = None,
        reply_backend: Optional[HandlerBackend] = None,
        exception_handler=None,
        last_update_id: int = 0,
        suppress_middleware_excepions: bool = False,
        state_storage=None,
        use_class_middlewares: bool = False,
        disable_notification: Optional[bool] = None,
        protect_content: Optional[bool] = None,
        allow_sending_without_reply: Optional[bool] = None,
        validate_token: bool = True,
        **kwargs,
    ):
        if validate_token and (not isinstance(token, str) or ":" not in token or re.search(r"\s", token)):
            raise ValueError("Token must look like 123456:SECRET and have no spaces: copy it from the bot's page in Settings")
        self.token = token
        self.parse_mode = parse_mode
        self.threaded = threaded
        self.skip_pending = skip_pending
        self.num_threads = num_threads
        self.last_update_id = last_update_id
        self.exception_handler = exception_handler
        self.suppress_middleware_excepions = suppress_middleware_excepions
        self.use_class_middlewares = use_class_middlewares
        self.disable_notification = disable_notification
        self.protect_content = protect_content
        self.allow_sending_without_reply = allow_sending_without_reply

        self.next_step_backend = next_step_backend or HandlerBackend()
        self.reply_backend = reply_backend or HandlerBackend()
        self.state_storage = state_storage or StateMemoryStorage()

        self.message_handlers: List[dict] = []
        self.edited_message_handlers: List[dict] = []
        self.channel_post_handlers: List[dict] = []
        self.edited_channel_post_handlers: List[dict] = []
        self.callback_query_handlers: List[dict] = []
        self.poll_handlers: List[dict] = []
        self.poll_answer_handlers: List[dict] = []
        self.my_chat_member_handlers: List[dict] = []
        self.chat_member_handlers: List[dict] = []
        self.message_reaction_handlers: List[dict] = []
        self.middlewares: List[dict] = []
        self.class_middlewares: List[BaseMiddleware] = []
        self.custom_filters: Dict[str, Any] = {}
        self.update_listener: List[Callable] = []

        self._me: Optional[types.User] = None
        self._pool: Optional[ThreadPoolExecutor] = ThreadPoolExecutor(max_workers=num_threads) if threaded else None
        self._stop = threading.Event()
        self._polling = False

        for f in (
            custom_filters.TextMatchFilter(), custom_filters.TextContainsFilter(), custom_filters.TextStartsFilter(),
            custom_filters.IsReplyFilter(), custom_filters.ForwardFilter(), custom_filters.IsDigitFilter(),
            custom_filters.ChatFilter(), custom_filters.StateFilter(self),
        ):
            self.add_custom_filter(f)

    # ------------------------------------------------------------------------------------------------------------
    # calls
    # ------------------------------------------------------------------------------------------------------------

    def _call(self, method: str, params: Optional[dict] = None, files: Optional[dict] = None, timeout: Optional[float] = None):
        return apihelper.call(self.token, method, params, files, timeout=timeout)

    def _send_params(self, chat_id, parse_mode=None, disable_notification=None, protect_content=None,
                     reply_to_message_id=None, allow_sending_without_reply=None, reply_markup=None,
                     reply_parameters=None, message_thread_id=None, **extra) -> dict:
        """What every send method has in common."""
        params: Dict[str, Any] = {"chat_id": chat_id}
        pm = parse_mode if parse_mode is not None else self.parse_mode
        if pm is not None:
            params["parse_mode"] = pm
        dn = disable_notification if disable_notification is not None else self.disable_notification
        if dn is not None:
            params["disable_notification"] = dn
        pc = protect_content if protect_content is not None else self.protect_content
        if pc is not None:
            params["protect_content"] = pc
        if reply_parameters is not None:
            params["reply_parameters"] = reply_parameters
        elif reply_to_message_id is not None:
            params["reply_to_message_id"] = reply_to_message_id
        aw = allow_sending_without_reply if allow_sending_without_reply is not None else self.allow_sending_without_reply
        if aw is not None and (reply_parameters is not None or reply_to_message_id is not None):
            params["allow_sending_without_reply"] = aw
        if reply_markup is not None:
            params["reply_markup"] = reply_markup
        if message_thread_id is not None:
            params["message_thread_id"] = message_thread_id
        params.update({k: v for k, v in extra.items() if v is not None})
        return params

    # ------------------------------------------------------------------------------------------------------------
    # getting updates
    # ------------------------------------------------------------------------------------------------------------

    def get_updates(self, offset: Optional[int] = None, limit: Optional[int] = None, timeout: int = 20,
                    allowed_updates: Optional[List[str]] = None, long_polling_timeout: int = 20) -> List[types.Update]:
        """Updates the server has for the bot. ``offset`` confirms everything before it."""
        params = {"offset": offset, "limit": limit, "timeout": long_polling_timeout, "allowed_updates": allowed_updates}
        result = self._call("getUpdates", params, timeout=max(timeout, long_polling_timeout + 10))
        return [types.Update.de_json(u) for u in result]

    def skip_updates(self):
        """Forgets what is waiting for the bot."""
        self.get_updates(-1, timeout=1, long_polling_timeout=0)
        updates = self.get_updates(-1, limit=1, timeout=1, long_polling_timeout=0)
        if updates:
            self.last_update_id = updates[-1].update_id
            self.get_updates(self.last_update_id + 1, timeout=1, long_polling_timeout=0)

    def set_webhook(self, url: Optional[str] = None, certificate=None, max_connections: Optional[int] = None,
                    allowed_updates: Optional[List[str]] = None, ip_address: Optional[str] = None,
                    drop_pending_updates: Optional[bool] = None, timeout: Optional[float] = None,
                    secret_token: Optional[str] = None) -> bool:
        """The server will POST updates to ``url`` (a public address) instead of waiting for ``get_updates``."""
        return self._call("setWebhook", {
            "url": url or "", "allowed_updates": allowed_updates, "drop_pending_updates": drop_pending_updates,
            "secret_token": secret_token,
        }, timeout=timeout)

    def delete_webhook(self, drop_pending_updates: Optional[bool] = None, timeout: Optional[float] = None) -> bool:
        return self._call("deleteWebhook", {"drop_pending_updates": drop_pending_updates}, timeout=timeout)

    remove_webhook = delete_webhook

    def get_webhook_info(self, timeout: Optional[float] = None) -> types.WebhookInfo:
        return types.WebhookInfo.de_json(self._call("getWebhookInfo", timeout=timeout))

    def run_webhook(self, listen: str = "0.0.0.0", port: int = 8443, url_path: str = "/", secret_token: Optional[str] = None):
        """
        A tiny web server for webhooks (call ``set_webhook`` with its public address first). It answers
        only to POSTs to ``url_path`` (with ``secret_token`` in ``X-Telegram-Bot-Api-Secret-Token`` when set).
        Blocks until ``stop_polling``.
        """
        import json
        from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

        bot = self

        class Handler(BaseHTTPRequestHandler):
            def do_POST(self):  # noqa: N802
                if self.path.split("?")[0] != url_path or (
                        secret_token and self.headers.get("X-Telegram-Bot-Api-Secret-Token") != secret_token):
                    self.send_response(403)
                    self.end_headers()
                    return
                body = self.rfile.read(int(self.headers.get("Content-Length", 0)))
                try:
                    bot.process_new_updates([types.Update.de_json(json.loads(body))])
                    self.send_response(200)
                except Exception:  # noqa: BLE001
                    logger.exception("webhook update failed")
                    self.send_response(500)
                self.end_headers()

            def log_message(self, *args):  # noqa: D401
                pass

        server = ThreadingHTTPServer((listen, port), Handler)
        server.timeout = 0.5
        self._stop.clear()
        try:
            while not self._stop.is_set():
                server.handle_request()
        finally:
            server.server_close()

    # ------------------------------------------------------------------------------------------------------------
    # polling
    # ------------------------------------------------------------------------------------------------------------

    def polling(self, non_stop: bool = False, skip_pending: bool = False, interval: float = 0, timeout: int = 20,
                long_polling_timeout: int = 20, logger_level: int = logging.ERROR,
                allowed_updates: Optional[List[str]] = None, restart_on_change: bool = False,
                path_to_watch: Optional[str] = None):
        """
        Asks the server for updates and runs the handlers, until ``stop_polling()`` is called.
        With ``non_stop`` a failed request is logged and tried again instead of ending the loop.
        """
        if skip_pending or self.skip_pending:
            self.skip_updates()
        logger.setLevel(logger_level)
        self._stop.clear()
        self._polling = True
        failures = 0
        try:
            while not self._stop.is_set():
                try:
                    updates = self.get_updates(offset=self.last_update_id + 1, allowed_updates=allowed_updates,
                                               timeout=timeout, long_polling_timeout=long_polling_timeout)
                    failures = 0
                    if updates:
                        self.process_new_updates(updates)
                except apihelper.ApiTelegramException as e:
                    if e.error_code == 401:
                        raise
                    if e.error_code == 429:
                        time.sleep(e.parameters.get("retry_after", 1))
                        continue
                    if not non_stop:
                        raise
                    failures += 1
                    logger.error("getUpdates: %s", e.description)
                    self._stop.wait(min(2 * failures, 30))
                except Exception as e:  # noqa: BLE001 - the network
                    if not non_stop:
                        raise
                    failures += 1
                    logger.error("polling failed: %s", e)
                    self._stop.wait(min(2 * failures, 30))
                if interval:
                    self._stop.wait(interval)
        finally:
            self._polling = False

    def infinity_polling(self, timeout: int = 20, skip_pending: bool = False, long_polling_timeout: int = 20,
                         logger_level: int = logging.ERROR, allowed_updates: Optional[List[str]] = None,
                         restart_on_change: bool = False, path_to_watch: Optional[str] = None, *args, **kwargs):
        """``polling`` that does not give up: network errors and the like are logged and tried again."""
        self._stop.clear()
        skip = skip_pending
        while not self._stop.is_set():
            try:
                self.polling(non_stop=True, skip_pending=skip, timeout=timeout, long_polling_timeout=long_polling_timeout,
                             logger_level=logger_level, allowed_updates=allowed_updates)
            except apihelper.ApiTelegramException as e:
                if e.error_code == 401:
                    raise
                logger.error("polling: %s", e)
            except Exception as e:  # noqa: BLE001
                logger.error("polling failed: %s", e)
            skip = False
            if not self._stop.is_set():
                self._stop.wait(3)

    def stop_polling(self):
        """Ends ``polling`` (it returns after the request in flight)."""
        self._stop.set()

    def stop_bot(self):
        self.stop_polling()
        if self._pool:
            self._pool.shutdown(wait=False)

    def set_update_listener(self, listener: Callable):
        """``listener(messages)`` is called with every batch of new messages."""
        self.update_listener.append(listener)

    # ------------------------------------------------------------------------------------------------------------
    # running the handlers
    # ------------------------------------------------------------------------------------------------------------

    def process_new_updates(self, updates: List[types.Update]):
        """Runs the handlers for updates (``polling`` calls it; so can your web framework for webhooks)."""
        groups: Dict[str, list] = {k: [] for k in _UPDATE_KINDS}
        for update in updates:
            if update.update_id is not None and update.update_id > self.last_update_id:
                self.last_update_id = update.update_id
            for kind in _UPDATE_KINDS:
                value = getattr(update, kind, None)
                if value is not None:
                    groups[kind].append(value)
        if groups["message"]:
            self.process_new_messages(groups["message"])
        for kind, handlers in (
            ("edited_message", self.edited_message_handlers),
            ("channel_post", self.channel_post_handlers),
            ("edited_channel_post", self.edited_channel_post_handlers),
        ):
            if groups[kind]:
                self._notify_command_handlers(handlers, groups[kind], kind)
        for kind, handlers in (
            ("callback_query", self.callback_query_handlers),
            ("poll", self.poll_handlers),
            ("poll_answer", self.poll_answer_handlers),
            ("my_chat_member", self.my_chat_member_handlers),
            ("chat_member", self.chat_member_handlers),
            ("message_reaction", self.message_reaction_handlers),
        ):
            if groups[kind]:
                self._notify_command_handlers(handlers, groups[kind], kind)

    def process_new_messages(self, new_messages: List[types.Message]):
        for listener in self.update_listener:
            self._exec(listener, new_messages)
        self._notify_next_handlers(new_messages)
        self._notify_reply_handlers(new_messages)
        self._notify_command_handlers(self.message_handlers, new_messages, "message")

    def _exec(self, fn: Callable, *args, **kwargs):
        """Runs ``fn`` in a worker thread (or here, when ``threaded=False``); a failure is logged, not fatal."""

        def run():
            try:
                fn(*args, **kwargs)
            except Exception as e:  # noqa: BLE001
                if self.exception_handler is not None and self.exception_handler.handle(e):
                    return
                logger.error("handler %s failed", getattr(fn, "__name__", fn), exc_info=True)

        if self._pool is not None:
            self._pool.submit(run)
        else:
            run()

    def _notify_next_handlers(self, new_messages: List[types.Message]):
        i = 0
        while i < len(new_messages):
            message = new_messages[i]
            handlers = self.next_step_backend.get_handlers(message.chat.id)
            if handlers:
                for h in handlers:
                    self._exec(h["callback"], message, *h["args"], **h["kwargs"])
                new_messages.pop(i)  # the message was an answer: the usual handlers do not see it
            else:
                i += 1

    def _notify_reply_handlers(self, new_messages: List[types.Message]):
        i = 0
        while i < len(new_messages):
            message = new_messages[i]
            reply = message.reply_to_message
            handlers = self.reply_backend.get_handlers(reply.message_id) if reply else None
            if handlers:
                for h in handlers:
                    self._exec(h["callback"], message, *h["args"], **h["kwargs"])
                new_messages.pop(i)
            else:
                i += 1

    def _test_filter(self, name: str, value, obj) -> bool:
        if name == "content_types":
            return obj.content_type in value
        if name == "regexp":
            return obj.content_type == "text" and bool(re.search(value, obj.text, re.IGNORECASE))
        if name == "commands":
            return obj.content_type == "text" and util.extract_command(obj.text) in value
        if name == "chat_types":
            return obj.chat.type in value
        if name == "func":
            return bool(value(obj))
        flt = self.custom_filters.get(name)
        if flt is None:
            raise ValueError(f"Unknown filter {name!r}: add it with bot.add_custom_filter()")
        if isinstance(flt, custom_filters.SimpleCustomFilter):
            return bool(flt.check(obj)) == bool(value)
        return bool(flt.check(obj, value))

    def _matches(self, handler: dict, obj) -> bool:
        for name, value in handler["filters"].items():
            if value is None:
                continue
            if not self._test_filter(name, value, obj):
                return False
        return True

    def _notify_command_handlers(self, handlers: List[dict], new_messages: list, kind: str):
        for obj in new_messages:
            for handler in handlers:
                try:
                    if not self._matches(handler, obj):
                        continue
                except Exception:  # noqa: BLE001 - a broken filter must not stop the other updates
                    logger.error("filter failed", exc_info=True)
                    continue
                self._exec(self._with_middleware, handler, obj, kind)
                break

    def _with_middleware(self, handler: dict, obj, kind: str):
        data: dict = {}
        skip = False
        for m in self.middlewares:
            if m["update_types"] is None or kind in m["update_types"]:
                m["function"](self, obj)
        done: List[BaseMiddleware] = []
        if self.use_class_middlewares:
            for cm in self.class_middlewares:
                if cm.update_types is None or kind in cm.update_types:
                    result = cm.pre_process(obj, data)
                    done.append(cm)
                    if isinstance(result, CancelUpdate):
                        return
                    if isinstance(result, SkipHandler):
                        skip = True
        error: Optional[BaseException] = None
        try:
            if not skip:
                if handler.get("pass_bot"):
                    handler["function"](obj, self)
                else:
                    handler["function"](obj)
        except Exception as e:  # noqa: BLE001
            error = e
            raise
        finally:
            for cm in reversed(done):
                cm.post_process(obj, data, error)

    # ------------------------------------------------------------------------------------------------------------
    # registering handlers
    # ------------------------------------------------------------------------------------------------------------

    def add_custom_filter(self, custom_filter):
        """Makes ``custom_filter.key`` usable as a keyword of the handler decorators."""
        self.custom_filters[custom_filter.key] = custom_filter

    def _filters(self, content_types=None, commands=None, regexp=None, func=None, chat_types=None, **kwargs) -> dict:
        if content_types is None:
            content_types = ["text"]
        if isinstance(content_types, str):
            content_types = [content_types]
        if isinstance(commands, str):
            commands = [commands]
        if isinstance(chat_types, str):
            chat_types = [chat_types]
        return {"content_types": content_types, "commands": commands, "regexp": regexp, "func": func,
                "chat_types": chat_types, **kwargs}

    def _decorator(self, store: List[dict], *, filters: dict, pass_bot: bool = False):
        def decorator(handler):
            store.append({"function": handler, "pass_bot": pass_bot, "filters": filters})
            return handler

        return decorator

    def message_handler(self, commands: Optional[List[str]] = None, regexp: Optional[str] = None,
                        func: Optional[Callable] = None, content_types: Optional[List[str]] = None,
                        chat_types: Optional[List[str]] = None, **kwargs):
        """
        Handles messages. All the given conditions must hold; the first handler that fits is the one that runs::

            @bot.message_handler(commands=["start"])
            @bot.message_handler(content_types=["photo", "document"])
            @bot.message_handler(regexp=r"^\\d+$")
            @bot.message_handler(func=lambda m: m.text and "hi" in m.text)
            @bot.message_handler(chat_types=["group", "supergroup"], commands=["ping"])
        """
        pass_bot = kwargs.pop("pass_bot", False)
        return self._decorator(self.message_handlers, filters=self._filters(
            content_types, commands, regexp, func, chat_types, **kwargs), pass_bot=pass_bot)

    def register_message_handler(self, callback: Callable, content_types=None, commands=None, regexp=None,
                                 func=None, chat_types=None, pass_bot: bool = False, **kwargs):
        self.message_handler(commands, regexp, func, content_types, chat_types, pass_bot=pass_bot, **kwargs)(callback)

    def edited_message_handler(self, commands=None, regexp=None, func=None, content_types=None, chat_types=None, **kwargs):
        return self._decorator(self.edited_message_handlers, filters=self._filters(
            content_types, commands, regexp, func, chat_types, **kwargs))

    def register_edited_message_handler(self, callback, content_types=None, commands=None, regexp=None, func=None,
                                        chat_types=None, pass_bot=False, **kwargs):
        self._decorator(self.edited_message_handlers, filters=self._filters(
            content_types, commands, regexp, func, chat_types, **kwargs), pass_bot=pass_bot)(callback)

    def channel_post_handler(self, commands=None, regexp=None, func=None, content_types=None, **kwargs):
        return self._decorator(self.channel_post_handlers, filters=self._filters(content_types, commands, regexp, func, None, **kwargs))

    def edited_channel_post_handler(self, commands=None, regexp=None, func=None, content_types=None, **kwargs):
        return self._decorator(self.edited_channel_post_handlers, filters=self._filters(content_types, commands, regexp, func, None, **kwargs))

    def callback_query_handler(self, func: Optional[Callable] = None, **kwargs):
        """A person pressed a button under a message: ``@bot.callback_query_handler(func=lambda c: c.data == "yes")``."""
        return self._decorator(self.callback_query_handlers, filters={"func": func, **kwargs})

    def register_callback_query_handler(self, callback, func=None, pass_bot=False, **kwargs):
        self._decorator(self.callback_query_handlers, filters={"func": func, **kwargs}, pass_bot=pass_bot)(callback)

    def poll_handler(self, func: Optional[Callable] = None, **kwargs):
        """The numbers of a poll the bot sent changed, or it was stopped."""
        return self._decorator(self.poll_handlers, filters={"func": func, **kwargs})

    def poll_answer_handler(self, func: Optional[Callable] = None, **kwargs):
        """A person voted in a poll the bot sent (not anonymous polls only)."""
        return self._decorator(self.poll_answer_handlers, filters={"func": func, **kwargs})

    def my_chat_member_handler(self, func: Optional[Callable] = None, **kwargs):
        """The bot was added to a group, removed from it, or blocked by a person."""
        return self._decorator(self.my_chat_member_handlers, filters={"func": func, **kwargs})

    def chat_member_handler(self, func: Optional[Callable] = None, **kwargs):
        return self._decorator(self.chat_member_handlers, filters={"func": func, **kwargs})

    def message_reaction_handler(self, func: Optional[Callable] = None, **kwargs):
        """A person reacted to a message (add ``message_reaction`` to ``allowed_updates``)."""
        return self._decorator(self.message_reaction_handlers, filters={"func": func, **kwargs})

    def middleware_handler(self, update_types: Optional[List[str]] = None):
        """A function ``f(bot_instance, update_object)`` that runs before the handlers of ``update_types``."""

        def decorator(handler):
            self.middlewares.append({"update_types": update_types, "function": handler})
            return handler

        return decorator

    def setup_middleware(self, middleware: BaseMiddleware):
        """A class middleware (``use_class_middlewares=True``)."""
        self.class_middlewares.append(middleware)

    # next step and reply handlers ----------------------------------------------------------------------------------

    def register_next_step_handler(self, message: types.Message, callback: Callable, *args, **kwargs):
        """The next message of this chat goes to ``callback(message, *args, **kwargs)`` instead of the handlers."""
        self.register_next_step_handler_by_chat_id(message.chat.id, callback, *args, **kwargs)

    def register_next_step_handler_by_chat_id(self, chat_id: int, callback: Callable, *args, **kwargs):
        self.next_step_backend.register_handler(chat_id, {"callback": callback, "args": args, "kwargs": kwargs})

    def clear_step_handler(self, message: types.Message):
        self.next_step_backend.clear_handlers(message.chat.id)

    def clear_step_handler_by_chat_id(self, chat_id: int):
        self.next_step_backend.clear_handlers(chat_id)

    def register_for_reply(self, message: types.Message, callback: Callable, *args, **kwargs):
        """An answer (a reply) to this message goes to ``callback``."""
        self.register_for_reply_by_message_id(message.message_id, callback, *args, **kwargs)

    def register_for_reply_by_message_id(self, message_id: int, callback: Callable, *args, **kwargs):
        self.reply_backend.register_handler(message_id, {"callback": callback, "args": args, "kwargs": kwargs})

    def clear_reply_handlers(self, message: types.Message):
        self.reply_backend.clear_handlers(message.message_id)

    def clear_reply_handlers_by_message_id(self, message_id: int):
        self.reply_backend.clear_handlers(message_id)

    # states ----------------------------------------------------------------------------------------------------------

    def set_state(self, user_id: int, state, chat_id: Optional[int] = None) -> bool:
        return self.state_storage.set_state(chat_id if chat_id is not None else user_id, user_id, state)

    def get_state(self, user_id: int, chat_id: Optional[int] = None):
        return self.state_storage.get_state(chat_id if chat_id is not None else user_id, user_id)

    def delete_state(self, user_id: int, chat_id: Optional[int] = None) -> bool:
        return self.state_storage.delete_state(chat_id if chat_id is not None else user_id, user_id)

    def reset_data(self, user_id: int, chat_id: Optional[int] = None) -> bool:
        return self.state_storage.reset_data(chat_id if chat_id is not None else user_id, user_id)

    def retrieve_data(self, user_id: int, chat_id: Optional[int] = None) -> ContextStateStorage:
        """``with bot.retrieve_data(user_id) as data: data["name"] = "x"``."""
        return ContextStateStorage(self, chat_id if chat_id is not None else user_id, user_id)

    def add_data(self, user_id: int, chat_id: Optional[int] = None, **kwargs):
        for k, v in kwargs.items():
            self.state_storage.set_data(chat_id if chat_id is not None else user_id, user_id, k, v)

    # ------------------------------------------------------------------------------------------------------------
    # the bot itself
    # ------------------------------------------------------------------------------------------------------------

    def get_me(self) -> types.User:
        """The bot's own account (``can_join_groups``, ``can_read_all_group_messages`` say how it is set up)."""
        self._me = types.User.de_json(self._call("getMe"))
        return self._me

    @property
    def user(self) -> types.User:
        return self._me or self.get_me()

    def log_out(self) -> bool:
        return self._call("logOut")

    def close(self) -> bool:
        return self._call("close")

    def set_my_commands(self, commands: List[types.BotCommand], scope=None, language_code: Optional[str] = None) -> bool:
        """The commands of the «Меню» button next to the input field."""
        return self._call("setMyCommands", {"commands": [c.to_dict() if hasattr(c, "to_dict") else c for c in commands]})

    def get_my_commands(self, scope=None, language_code: Optional[str] = None) -> List[types.BotCommand]:
        return [types.BotCommand.de_json(c) for c in self._call("getMyCommands")]

    def delete_my_commands(self, scope=None, language_code: Optional[str] = None) -> bool:
        return self._call("deleteMyCommands")

    def set_my_name(self, name: Optional[str] = None, language_code: Optional[str] = None) -> bool:
        return self._call("setMyName", {"name": name})

    def get_my_name(self, language_code: Optional[str] = None) -> types.BotName:
        return types.BotName.de_json(self._call("getMyName"))

    def set_my_description(self, description: Optional[str] = None, language_code: Optional[str] = None) -> bool:
        """«Что умеет этот бот?» — the text of an empty chat with the bot."""
        return self._call("setMyDescription", {"description": description or ""})

    def get_my_description(self, language_code: Optional[str] = None) -> types.BotDescription:
        return types.BotDescription.de_json(self._call("getMyDescription"))

    def set_my_short_description(self, short_description: Optional[str] = None, language_code: Optional[str] = None) -> bool:
        """«О боте» — the short text of the profile."""
        return self._call("setMyShortDescription", {"short_description": short_description or ""})

    def get_my_short_description(self, language_code: Optional[str] = None) -> types.BotShortDescription:
        return types.BotShortDescription.de_json(self._call("getMyShortDescription"))

    def set_chat_menu_button(self, chat_id: Optional[int] = None, menu_button: Optional[types.MenuButton] = None) -> bool:
        return self._call("setChatMenuButton", {"menu_button": menu_button})

    def get_chat_menu_button(self, chat_id: Optional[int] = None) -> types.MenuButton:
        return types.MenuButton.de_json(self._call("getChatMenuButton"))

    # ------------------------------------------------------------------------------------------------------------
    # sending
    # ------------------------------------------------------------------------------------------------------------

    def _send(self, method: str, params: dict, files: Optional[dict] = None, timeout: Optional[float] = None) -> types.Message:
        return types.Message.de_json(self._call(method, params, files, timeout))

    def send_message(self, chat_id: ChatId, text: str, parse_mode: Optional[str] = None,
                     entities: Optional[List[types.MessageEntity]] = None, disable_web_page_preview: Optional[bool] = None,
                     disable_notification: Optional[bool] = None, protect_content: Optional[bool] = None,
                     reply_to_message_id: Optional[int] = None, allow_sending_without_reply: Optional[bool] = None,
                     reply_markup: Optional[Markup] = None, timeout: Optional[float] = None,
                     message_thread_id: Optional[int] = None, reply_parameters: Optional[types.ReplyParameters] = None,
                     link_preview_options=None) -> types.Message:
        """
        Sends text. ``chat_id`` is ``message.chat.id`` (for a private chat it is the person's id). Long texts
        (over 4096 characters) are not cut: split them with ``util.smart_split``.
        """
        params = self._send_params(chat_id, parse_mode, disable_notification, protect_content, reply_to_message_id,
                                   allow_sending_without_reply, reply_markup, reply_parameters, message_thread_id,
                                   text=text, entities=_entities(entities))
        if entities:
            params.pop("parse_mode", None)
        return self._send("sendMessage", params, timeout=timeout)

    def reply_to(self, message: types.Message, text: str, **kwargs) -> types.Message:
        """``send_message`` to the chat of ``message``, as an answer to it."""
        return self.send_message(message.chat.id, text, reply_to_message_id=message.message_id, **kwargs)

    def _media(self, method: str, field: str, chat_id, media, caption=None, parse_mode=None, caption_entities=None,
               disable_notification=None, protect_content=None, reply_to_message_id=None,
               allow_sending_without_reply=None, reply_markup=None, timeout=None, message_thread_id=None,
               reply_parameters=None, **extra) -> types.Message:
        params = self._send_params(chat_id, parse_mode, disable_notification, protect_content, reply_to_message_id,
                                   allow_sending_without_reply, reply_markup, reply_parameters, message_thread_id,
                                   caption=caption, caption_entities=_entities(caption_entities), **extra)
        if caption_entities:
            params.pop("parse_mode", None)
        files = None
        if _is_upload(media):
            files = {field: _upload(media)}
        else:
            params[field] = media
        return self._send(method, params, files, timeout)

    def send_photo(self, chat_id: ChatId, photo, caption: Optional[str] = None, parse_mode: Optional[str] = None,
                   caption_entities=None, disable_notification=None, protect_content=None, reply_to_message_id=None,
                   allow_sending_without_reply=None, reply_markup=None, timeout=None, message_thread_id=None,
                   reply_parameters=None, **kwargs) -> types.Message:
        """``photo``: a ``file_id`` (a photo the bot got), an address, or a file: ``open("a.png", "rb")``, bytes."""
        return self._media("sendPhoto", "photo", chat_id, photo, caption, parse_mode, caption_entities,
                           disable_notification, protect_content, reply_to_message_id, allow_sending_without_reply,
                           reply_markup, timeout, message_thread_id, reply_parameters)

    def send_document(self, chat_id: ChatId, document, reply_to_message_id=None, caption=None, reply_markup=None,
                      parse_mode=None, disable_notification=None, timeout=None, thumbnail=None,
                      caption_entities=None, allow_sending_without_reply=None, protect_content=None,
                      message_thread_id=None, reply_parameters=None, visible_file_name=None, **kwargs) -> types.Message:
        """Any file, as a file (a photo sent this way is not shown as a picture)."""
        return self._media("sendDocument", "document", chat_id, _named(document, visible_file_name), caption,
                           parse_mode, caption_entities, disable_notification, protect_content, reply_to_message_id,
                           allow_sending_without_reply, reply_markup, timeout, message_thread_id, reply_parameters)

    def send_video(self, chat_id: ChatId, video, duration=None, caption=None, reply_to_message_id=None,
                   reply_markup=None, parse_mode=None, supports_streaming=None, disable_notification=None,
                   timeout=None, thumbnail=None, width=None, height=None, caption_entities=None,
                   allow_sending_without_reply=None, protect_content=None, message_thread_id=None,
                   reply_parameters=None, **kwargs) -> types.Message:
        return self._media("sendVideo", "video", chat_id, video, caption, parse_mode, caption_entities,
                           disable_notification, protect_content, reply_to_message_id, allow_sending_without_reply,
                           reply_markup, timeout, message_thread_id, reply_parameters,
                           duration=duration, width=width, height=height)

    def send_animation(self, chat_id: ChatId, animation, duration=None, caption=None, reply_to_message_id=None,
                       reply_markup=None, parse_mode=None, disable_notification=None, timeout=None, thumbnail=None,
                       caption_entities=None, allow_sending_without_reply=None, width=None, height=None,
                       protect_content=None, message_thread_id=None, reply_parameters=None, **kwargs) -> types.Message:
        """A GIF or a short video."""
        return self._media("sendAnimation", "animation", chat_id, animation, caption, parse_mode, caption_entities,
                           disable_notification, protect_content, reply_to_message_id, allow_sending_without_reply,
                           reply_markup, timeout, message_thread_id, reply_parameters,
                           duration=duration, width=width, height=height)

    def send_audio(self, chat_id: ChatId, audio, caption=None, duration=None, performer=None, title=None,
                   reply_to_message_id=None, reply_markup=None, parse_mode=None, disable_notification=None,
                   timeout=None, thumbnail=None, caption_entities=None, allow_sending_without_reply=None,
                   protect_content=None, message_thread_id=None, reply_parameters=None, **kwargs) -> types.Message:
        """Music or any sound as a file."""
        return self._media("sendAudio", "audio", chat_id, audio, caption, parse_mode, caption_entities,
                           disable_notification, protect_content, reply_to_message_id, allow_sending_without_reply,
                           reply_markup, timeout, message_thread_id, reply_parameters, duration=duration)

    def send_voice(self, chat_id: ChatId, voice, caption=None, duration=None, reply_to_message_id=None,
                   reply_markup=None, parse_mode=None, disable_notification=None, timeout=None,
                   caption_entities=None, allow_sending_without_reply=None, protect_content=None,
                   message_thread_id=None, reply_parameters=None, **kwargs) -> types.Message:
        """A voice message (OGG, MP3, M4A, WAV…)."""
        return self._media("sendVoice", "voice", chat_id, voice, caption, parse_mode, caption_entities,
                           disable_notification, protect_content, reply_to_message_id, allow_sending_without_reply,
                           reply_markup, timeout, message_thread_id, reply_parameters, duration=duration)

    def send_video_note(self, chat_id: ChatId, data, duration=None, length=None, reply_to_message_id=None,
                        reply_markup=None, disable_notification=None, timeout=None, thumbnail=None,
                        allow_sending_without_reply=None, protect_content=None, message_thread_id=None,
                        reply_parameters=None, **kwargs) -> types.Message:
        """A round video message («кружок»)."""
        return self._media("sendVideoNote", "video_note", chat_id, data, None, None, None, disable_notification,
                           protect_content, reply_to_message_id, allow_sending_without_reply, reply_markup, timeout,
                           message_thread_id, reply_parameters, duration=duration, length=length)

    def send_media_group(self, chat_id: ChatId, media: List[types.InputMedia], disable_notification=None,
                         protect_content=None, reply_to_message_id=None, timeout=None,
                         allow_sending_without_reply=None, message_thread_id=None, reply_parameters=None,
                         **kwargs) -> List[types.Message]:
        """An album of 2–10 photos, videos or files — one message in TimbaGram (``message.attachments`` lists them)."""
        params = self._send_params(chat_id, None, disable_notification, protect_content, reply_to_message_id,
                                   allow_sending_without_reply, None, reply_parameters, message_thread_id)
        files = {}
        for item in media:
            part = item.file_part()
            if part:
                files[part[0]] = _upload(part[1])
        params["media"] = [m.to_dict() for m in media]
        result = self._call("sendMediaGroup", params, files or None, timeout)
        return [types.Message.de_json(m) for m in result]

    def send_sticker(self, chat_id: ChatId, sticker, reply_to_message_id=None, reply_markup=None,
                     disable_notification=None, timeout=None, allow_sending_without_reply=None,
                     protect_content=None, message_thread_id=None, reply_parameters=None, **kwargs) -> types.Message:
        """``sticker``: ``"tg:happy"`` (a built-in smiley: hi, happy, lol, love, wink, cool, kiss, shy, tongue, wow,
        think, sad, cry, angry, scared, sleep, party, like, rich, star, facepalm, heart, dead, ok) or the
        ``file_id`` of a sticker the bot got."""
        params = self._send_params(chat_id, None, disable_notification, protect_content, reply_to_message_id,
                                   allow_sending_without_reply, reply_markup, reply_parameters, message_thread_id,
                                   sticker=sticker)
        return self._send("sendSticker", params, timeout=timeout)

    def send_poll(self, chat_id: ChatId, question: str, options: List[Union[str, types.InputPollOption]],
                  is_anonymous: Optional[bool] = None, type: Optional[str] = None,
                  allows_multiple_answers: Optional[bool] = None, correct_option_id: Optional[int] = None,
                  explanation: Optional[str] = None, explanation_parse_mode: Optional[str] = None,
                  open_period: Optional[int] = None, close_date=None, is_closed: Optional[bool] = None,
                  disable_notification: Optional[bool] = None, reply_to_message_id: Optional[int] = None,
                  reply_markup: Optional[Markup] = None, allow_sending_without_reply: Optional[bool] = None,
                  timeout: Optional[float] = None, explanation_entities=None, protect_content: Optional[bool] = None,
                  message_thread_id: Optional[int] = None, reply_parameters=None, question_parse_mode=None,
                  **kwargs) -> types.Message:
        """
        A poll. ``type="quiz"`` needs ``correct_option_id``; ``is_anonymous=False`` makes the bot learn who voted
        (``poll_answer_handler``); ``open_period`` closes it after that many seconds.
        """
        params = self._send_params(chat_id, None, disable_notification, protect_content, reply_to_message_id,
                                   allow_sending_without_reply, reply_markup, reply_parameters, message_thread_id,
                                   question=question, is_anonymous=is_anonymous, type=type,
                                   allows_multiple_answers=allows_multiple_answers,
                                   correct_option_id=correct_option_id, explanation=explanation,
                                   open_period=open_period, close_date=_timestamp(close_date), is_closed=is_closed)
        params["options"] = [o.to_dict() if isinstance(o, types.InputPollOption) else o for o in options]
        return self._send("sendPoll", params, timeout=timeout)

    # ------------------------------------------------------------------------------------------------------------
    # ТК: invoices, balances, payouts
    # ------------------------------------------------------------------------------------------------------------

    def send_invoice(self, chat_id: ChatId, title: str, description: str = "", payload: str = "",
                     amount: Optional[int] = None, prices: Optional[List[Union[types.LabeledPrice, dict]]] = None,
                     expires_in: Optional[int] = None, disable_notification: Optional[bool] = None,
                     reply_to_message_id: Optional[int] = None, reply_markup: Optional[Markup] = None,
                     allow_sending_without_reply: Optional[bool] = None, timeout: Optional[float] = None,
                     reply_parameters=None, message_thread_id=None, protect_content: Optional[bool] = None,
                     **kwargs) -> types.Message:
        """
        Sends a person (a private chat) an invoice in ТК: the message has the button «Оплатить», and when it is paid the
        bot gets a message with ``content_type == "successful_payment"`` (``message.successful_payment.invoice_payload``
        is your ``payload``). ``amount`` is whole ТК (or ``prices`` — their sum). ``reply_markup`` adds your own buttons
        under the pay button. ``message.invoice.invoice_id`` names the invoice for ``refund_payment`` and ``cancel_invoice``.
        """
        params = self._send_params(chat_id, None, disable_notification, protect_content, reply_to_message_id,
                                   allow_sending_without_reply, reply_markup, reply_parameters, message_thread_id,
                                   title=title, description=description, payload=payload, amount=amount,
                                   expires_in=expires_in)
        if prices:
            params["prices"] = [p.to_dict() if isinstance(p, types.LabeledPrice) else p for p in prices]
        return self._send("sendInvoice", params, timeout=timeout)

    def get_invoice(self, invoice_id: int) -> types.Invoice:
        """An invoice of this bot with its ``status``."""
        return types.Invoice.de_json(self._call("getInvoice", {"invoice_id": invoice_id}))

    def cancel_invoice(self, invoice_id: int) -> bool:
        """Withdraws an invoice nobody paid yet."""
        return self._call("cancelInvoice", {"invoice_id": invoice_id})

    def refund_payment(self, invoice_id: int) -> bool:
        """Gives the money of a paid invoice back to the person, out of the bot's till."""
        return self._call("refundPayment", {"invoice_id": invoice_id})

    def get_my_balance(self) -> types.Balance:
        """
        What is in the bot's till: its own account, or the owner's balance when the owner chose that on the bot's page
        (``/setwallet``); ``wallet`` says which.
        """
        return types.Balance.de_json(self._call("getMyBalance"))

    def get_user_balance(self, user_id: int) -> types.Balance:
        """The balance of a person who wrote to the bot and did not block it (403 otherwise)."""
        return types.Balance.de_json(self._call("getUserBalance", {"user_id": user_id}))

    def send_coins(self, user_id: int, amount: int, comment: Optional[str] = None) -> bool:
        """Pays ТК to a person out of the bot's till (a prize, a payout). The person gets a notice."""
        return self._call("sendCoins", {"user_id": user_id, "amount": amount, "comment": comment})

    def get_my_transactions(self, offset: Optional[int] = None, limit: Optional[int] = None) -> List[types.CoinTransaction]:
        """The book of the bot's till, newest first."""
        return [types.CoinTransaction.de_json(x) for x in self._call("getMyTransactions", {"offset": offset, "limit": limit})]

    def stop_poll(self, chat_id: ChatId, message_id: int, reply_markup: Optional[Markup] = None) -> types.Poll:
        """Stops a poll the bot sent: nobody can vote any more."""
        return types.Poll.de_json(self._call("stopPoll", {"chat_id": chat_id, "message_id": message_id}))

    def send_checklist(self, chat_id: ChatId, checklist: Optional[Union[types.InputChecklist, dict]] = None,
                       title: Optional[str] = None, tasks: Optional[List[Union[str, types.InputChecklistTask]]] = None,
                       others_can_add_tasks: Optional[bool] = None, disable_notification: Optional[bool] = None,
                       protect_content: Optional[bool] = None, reply_to_message_id: Optional[int] = None,
                       reply_markup: Optional[Markup] = None, reply_parameters=None, timeout: Optional[float] = None,
                       **kwargs) -> types.Message:
        """
        A checklist: everyone in the chat ticks tasks (the bot hears about it: ``message.checklist_tasks_done``)::

            bot.send_checklist(chat_id, title="Buy", tasks=["Bread", "Milk"])
            bot.send_checklist(chat_id, types.InputChecklist("Buy", ["Bread", "Milk"], others_can_add_tasks=True))
        """
        if checklist is None:
            if title is None or tasks is None:
                raise ValueError("send_checklist needs a checklist, or a title and tasks")
            checklist = types.InputChecklist(title, tasks, others_can_add_tasks)
        params = self._send_params(chat_id, None, disable_notification, protect_content, reply_to_message_id, None,
                                   reply_markup, reply_parameters)
        params["checklist"] = checklist
        return self._send("sendChecklist", params, timeout=timeout)

    def edit_message_checklist(self, chat_id: ChatId, message_id: int,
                               checklist: Union[types.InputChecklist, dict]) -> types.Message:
        """Replaces the title and tasks of a checklist the bot sent (tasks with a known ``id`` keep their tick)."""
        return self._send("editMessageChecklist", {"chat_id": chat_id, "message_id": message_id, "checklist": checklist})

    def send_chat_action(self, chat_id: ChatId, action: str, timeout: Optional[float] = None,
                         message_thread_id: Optional[int] = None) -> bool:
        """``typing``, ``upload_photo``, ``record_voice``…: the other side sees «печатает…»."""
        return self._call("sendChatAction", {"chat_id": chat_id, "action": action}, timeout=timeout)

    def forward_message(self, chat_id: ChatId, from_chat_id: ChatId, message_id: int,
                        disable_notification: Optional[bool] = None, protect_content: Optional[bool] = None,
                        timeout: Optional[float] = None, message_thread_id: Optional[int] = None) -> types.Message:
        return self._send("forwardMessage", {"chat_id": chat_id, "from_chat_id": from_chat_id, "message_id": message_id,
                                             "disable_notification": disable_notification}, timeout=timeout)

    def forward_messages(self, chat_id: ChatId, from_chat_id: ChatId, message_ids: List[int], **kwargs) -> List[types.MessageID]:
        return [types.MessageID.de_json(m) for m in self._call(
            "forwardMessages", {"chat_id": chat_id, "from_chat_id": from_chat_id, "message_ids": message_ids})]

    def copy_message(self, chat_id: ChatId, from_chat_id: ChatId, message_id: int, caption: Optional[str] = None,
                     parse_mode: Optional[str] = None, caption_entities=None, disable_notification=None,
                     protect_content=None, reply_to_message_id=None, allow_sending_without_reply=None,
                     reply_markup: Optional[Markup] = None, timeout: Optional[float] = None,
                     message_thread_id=None, reply_parameters=None) -> types.MessageID:
        """The same message as a new one from the bot (no «forwarded from»)."""
        params = self._send_params(chat_id, parse_mode, disable_notification, protect_content, reply_to_message_id,
                                   allow_sending_without_reply, reply_markup, reply_parameters, message_thread_id,
                                   from_chat_id=from_chat_id, message_id=message_id, caption=caption,
                                   caption_entities=_entities(caption_entities))
        return types.MessageID.de_json(self._call("copyMessage", params, timeout=timeout))

    def copy_messages(self, chat_id: ChatId, from_chat_id: ChatId, message_ids: List[int], **kwargs) -> List[types.MessageID]:
        return [types.MessageID.de_json(m) for m in self._call(
            "copyMessages", {"chat_id": chat_id, "from_chat_id": from_chat_id, "message_ids": message_ids})]

    def set_message_reaction(self, chat_id: ChatId, message_id: int,
                            reaction: Optional[List[Union[types.ReactionTypeEmoji, str]]] = None,
                            is_big: Optional[bool] = None) -> bool:
        """Puts a reaction (one emoji of the app's list: 👍 ❤️ 🔥 😂 😮 😢 👎 🎉…) on a message; ``[]`` takes it away."""
        items = [{"type": "emoji", "emoji": r} if isinstance(r, str) else r.to_dict() for r in (reaction or [])]
        return self._call("setMessageReaction", {"chat_id": chat_id, "message_id": message_id, "reaction": items,
                                                 "is_big": is_big})

    # ------------------------------------------------------------------------------------------------------------
    # changing and removing
    # ------------------------------------------------------------------------------------------------------------

    def edit_message_text(self, text: str, chat_id: Optional[ChatId] = None, message_id: Optional[int] = None,
                          inline_message_id: Optional[str] = None, parse_mode: Optional[str] = None,
                          entities=None, disable_web_page_preview: Optional[bool] = None,
                          reply_markup: Optional[types.InlineKeyboardMarkup] = None,
                          link_preview_options=None) -> types.Message:
        """
        Changes a message of the bot. Without ``reply_markup`` the buttons under it go away (as in Telegram),
        so pass the keyboard again to keep it.
        """
        params: Dict[str, Any] = {"chat_id": chat_id, "message_id": message_id, "text": text,
                                  "parse_mode": parse_mode if parse_mode is not None else self.parse_mode,
                                  "entities": _entities(entities), "reply_markup": reply_markup}
        if entities:
            params.pop("parse_mode")
        return self._send("editMessageText", params)

    def edit_message_caption(self, caption: str, chat_id: Optional[ChatId] = None, message_id: Optional[int] = None,
                             inline_message_id: Optional[str] = None, parse_mode: Optional[str] = None,
                             caption_entities=None, reply_markup: Optional[types.InlineKeyboardMarkup] = None) -> types.Message:
        params: Dict[str, Any] = {"chat_id": chat_id, "message_id": message_id, "caption": caption,
                                  "parse_mode": parse_mode if parse_mode is not None else self.parse_mode,
                                  "caption_entities": _entities(caption_entities), "reply_markup": reply_markup}
        return self._send("editMessageCaption", params)

    def edit_message_reply_markup(self, chat_id: Optional[ChatId] = None, message_id: Optional[int] = None,
                                  inline_message_id: Optional[str] = None,
                                  reply_markup: Optional[types.InlineKeyboardMarkup] = None) -> types.Message:
        """Changes (or, with ``None``, removes) the buttons under a message."""
        return self._send("editMessageReplyMarkup", {"chat_id": chat_id, "message_id": message_id,
                                                     "reply_markup": reply_markup})

    def delete_message(self, chat_id: ChatId, message_id: int, timeout: Optional[float] = None) -> bool:
        return self._call("deleteMessage", {"chat_id": chat_id, "message_id": message_id}, timeout=timeout)

    def delete_messages(self, chat_id: ChatId, message_ids: List[int]) -> bool:
        return self._call("deleteMessages", {"chat_id": chat_id, "message_ids": message_ids})

    def pin_chat_message(self, chat_id: ChatId, message_id: int, disable_notification: Optional[bool] = None) -> bool:
        return self._call("pinChatMessage", {"chat_id": chat_id, "message_id": message_id})

    def unpin_chat_message(self, chat_id: ChatId, message_id: Optional[int] = None) -> bool:
        return self._call("unpinChatMessage", {"chat_id": chat_id, "message_id": message_id})

    def unpin_all_chat_messages(self, chat_id: ChatId) -> bool:
        return self._call("unpinAllChatMessages", {"chat_id": chat_id})

    def answer_callback_query(self, callback_query_id: str, text: Optional[str] = None,
                              show_alert: Optional[bool] = None, url: Optional[str] = None,
                              cache_time: Optional[int] = None) -> bool:
        """
        Answers a press of a button: a small notice (``text``), a window with an OK button (``show_alert=True``) or
        a link (``url``). Without it the button keeps spinning for a few seconds.
        """
        return self._call("answerCallbackQuery", {"callback_query_id": callback_query_id, "text": text,
                                                  "show_alert": show_alert, "url": url, "cache_time": cache_time})

    # ------------------------------------------------------------------------------------------------------------
    # chats and people
    # ------------------------------------------------------------------------------------------------------------

    def get_chat(self, chat_id: ChatId) -> types.Chat:
        return types.Chat.de_json(self._call("getChat", {"chat_id": chat_id}))

    def get_user_by_username(self, username: str) -> types.User:
        """
        A person's public profile by ``@username`` (the ``@`` and the letter case do not matter): ``id``, names,
        ``is_bot``, ``is_premium``. The ``id`` is what other methods take as ``user_id`` (and, for a private chat,
        as ``chat_id`` once the person has written to the bot). Raises ``ApiTelegramException`` with code 400 and
        ``user not found`` when there is nobody by that name. A bot may look up 120 names a minute.
        """
        return types.User.de_json(self._call("getUserByUsername", {"username": username}))

    def get_chat_member(self, chat_id: ChatId, user_id: int) -> types.ChatMember:
        return types.ChatMember.de_json(self._call("getChatMember", {"chat_id": chat_id, "user_id": user_id}))

    def get_chat_member_count(self, chat_id: ChatId) -> int:
        return self._call("getChatMemberCount", {"chat_id": chat_id})

    get_chat_members_count = get_chat_member_count

    def get_chat_administrators(self, chat_id: ChatId) -> List[types.ChatMember]:
        return [types.ChatMember.de_json(m) for m in self._call("getChatAdministrators", {"chat_id": chat_id})]

    def leave_chat(self, chat_id: ChatId) -> bool:
        return self._call("leaveChat", {"chat_id": chat_id})

    def ban_chat_member(self, chat_id: ChatId, user_id: int, until_date=None, revoke_messages: Optional[bool] = None) -> bool:
        """Removes a person from a group and keeps them out (until ``until_date``, or for good)."""
        return self._call("banChatMember", {"chat_id": chat_id, "user_id": user_id, "until_date": _timestamp(until_date)})

    kick_chat_member = ban_chat_member

    def unban_chat_member(self, chat_id: ChatId, user_id: int, only_if_banned: Optional[bool] = False) -> bool:
        return self._call("unbanChatMember", {"chat_id": chat_id, "user_id": user_id})

    def restrict_chat_member(self, chat_id: ChatId, user_id: int, until_date=None,
                             can_send_messages: Optional[bool] = None, permissions: Optional[types.ChatPermissions] = None,
                             **kwargs) -> bool:
        """Here a person can be muted (``can_send_messages=False``) or let write again (``True``)."""
        if permissions is not None and can_send_messages is None:
            can_send_messages = permissions.can_send_messages
        return self._call("restrictChatMember", {"chat_id": chat_id, "user_id": user_id, "until_date": _timestamp(until_date),
                                                 "permissions": {"can_send_messages": bool(can_send_messages)}})

    def promote_chat_member(self, chat_id: ChatId, user_id: int, can_change_info: Optional[bool] = None,
                            can_post_messages: Optional[bool] = None, can_edit_messages: Optional[bool] = None,
                            can_delete_messages: Optional[bool] = None, can_invite_users: Optional[bool] = None,
                            can_restrict_members: Optional[bool] = None, can_pin_messages: Optional[bool] = None,
                            can_promote_members: Optional[bool] = None, **kwargs) -> bool:
        """Makes a member an administrator with these rights (all ``False``: a member again)."""
        return self._call("promoteChatMember", {
            "chat_id": chat_id, "user_id": user_id, "can_change_info": can_change_info,
            "can_post_messages": can_post_messages, "can_edit_messages": can_edit_messages,
            "can_delete_messages": can_delete_messages, "can_invite_users": can_invite_users,
            "can_restrict_members": can_restrict_members, "can_pin_messages": can_pin_messages,
            "can_promote_members": can_promote_members})

    def set_chat_permissions(self, chat_id: ChatId, permissions: types.ChatPermissions, **kwargs) -> bool:
        return self._call("setChatPermissions", {"chat_id": chat_id, "permissions": permissions})

    def set_chat_title(self, chat_id: ChatId, title: str) -> bool:
        return self._call("setChatTitle", {"chat_id": chat_id, "title": title})

    def set_chat_description(self, chat_id: ChatId, description: Optional[str] = None) -> bool:
        return self._call("setChatDescription", {"chat_id": chat_id, "description": description or ""})

    def export_chat_invite_link(self, chat_id: ChatId) -> str:
        return self._call("exportChatInviteLink", {"chat_id": chat_id})

    def get_user_profile_photos(self, user_id: int, offset: Optional[int] = None, limit: Optional[int] = None) -> types.UserProfilePhotos:
        return types.UserProfilePhotos.de_json(self._call("getUserProfilePhotos", {"user_id": user_id}))

    # files -----------------------------------------------------------------------------------------------------------

    def get_file(self, file_id: str) -> types.File:
        """Where a file the bot got can be downloaded from: pass ``.file_path`` to ``download_file``."""
        return types.File.de_json(self._call("getFile", {"file_id": file_id}))

    def get_file_url(self, file_id: str) -> str:
        return apihelper.file_url(self.token, self.get_file(file_id).file_path)

    def download_file(self, file_path: str) -> bytes:
        return apihelper.download(self.token, file_path)

    # convenience -----------------------------------------------------------------------------------------------------

    def send_dice_like(self, *args, **kwargs):  # pragma: no cover - not in TimbaGram
        raise NotImplementedError("dice are not part of TimbaGram")


def _is_upload(media) -> bool:
    """A file to send with the request, as opposed to a ``file_id`` or an address."""
    return not isinstance(media, str)


def _upload(media):
    if isinstance(media, (bytes, bytearray)):
        return types.InputFile(bytes(media), "file" + util.guess_extension(bytes(media)))
    return media


def _named(media, name: Optional[str]):
    if name and _is_upload(media):
        return types.InputFile(media if not isinstance(media, types.InputFile) else media.file, name)
    return media


TeleBot = TimbaBot

from .async_timbabot import AsyncTimbaBot  # noqa: E402

AsyncTeleBot = AsyncTimbaBot

__all__ = [
    "TimbaBot", "TeleBot", "AsyncTimbaBot", "AsyncTeleBot", "types", "util", "apihelper", "custom_filters",
    "State", "StatesGroup", "StateMemoryStorage", "BaseMiddleware", "CancelUpdate", "SkipHandler",
    "ApiTelegramException", "ApiException", "DEFAULT_UPDATES",
]

ApiTelegramException = apihelper.ApiTelegramException
ApiException = apihelper.ApiException
