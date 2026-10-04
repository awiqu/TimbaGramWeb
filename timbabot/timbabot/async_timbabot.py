# -*- coding: utf-8 -*-
"""
``AsyncTimbaBot`` — the same bot for ``asyncio`` (like ``telebot.async_telebot.AsyncTeleBot``): handlers are
``async def`` functions and every API method is awaited::

    bot = AsyncTimbaBot("123456:TOKEN", base_url="https://timbagram.example")

    @bot.message_handler(commands=["start"])
    async def start(message):
        await bot.reply_to(message, "Привет!")

    asyncio.run(bot.polling())

The calls themselves go through the same blocking HTTP code in worker threads, so nothing else is needed (no aiohttp).
"""
import asyncio
import functools
import inspect
import logging
from typing import List, Optional

from . import TimbaBot, apihelper, types
from .handler_backends import BaseMiddleware, CancelUpdate, SkipHandler

logger = logging.getLogger("timbabot")

_API = (
    "get_updates set_webhook delete_webhook remove_webhook get_webhook_info get_me log_out close set_my_commands "
    "get_my_commands delete_my_commands set_my_name get_my_name set_my_description get_my_description "
    "set_my_short_description get_my_short_description set_chat_menu_button get_chat_menu_button send_message "
    "send_photo send_document send_video send_animation send_audio send_voice send_video_note send_media_group "
    "send_sticker send_poll stop_poll send_checklist edit_message_checklist send_chat_action forward_message "
    "forward_messages copy_message copy_messages set_message_reaction edit_message_text edit_message_caption "
    "edit_message_reply_markup delete_message delete_messages pin_chat_message unpin_chat_message "
    "unpin_all_chat_messages answer_callback_query get_chat get_chat_member get_chat_member_count "
    "get_chat_members_count get_chat_administrators leave_chat ban_chat_member kick_chat_member unban_chat_member "
    "restrict_chat_member promote_chat_member set_chat_permissions set_chat_title set_chat_description "
    "export_chat_invite_link get_user_profile_photos get_file download_file send_invoice get_invoice cancel_invoice "
    "refund_payment get_my_balance get_user_balance send_coins get_my_transactions"
).split()


def _awaitable(name: str):
    sync = getattr(TimbaBot, name)

    @functools.wraps(sync)
    async def method(self, *args, **kwargs):
        loop = asyncio.get_running_loop()
        return await loop.run_in_executor(None, functools.partial(sync, self, *args, **kwargs))

    return method


class AsyncTimbaBot(TimbaBot):
    def __init__(self, token: str, parse_mode: Optional[str] = None, **kwargs):
        kwargs["threaded"] = False
        super().__init__(token, parse_mode=parse_mode, **kwargs)
        self.loop: Optional[asyncio.AbstractEventLoop] = None

    # handlers --------------------------------------------------------------------------------------------------

    def _exec(self, fn, *args, **kwargs):
        """Handlers run as tasks of the event loop (a plain function is fine, too)."""

        async def run():
            try:
                result = fn(*args, **kwargs)
                if inspect.isawaitable(result):
                    await result
            except Exception as e:  # noqa: BLE001
                if self.exception_handler is not None and self.exception_handler.handle(e):
                    return
                logger.error("handler %s failed", getattr(fn, "__name__", fn), exc_info=True)

        asyncio.ensure_future(run())

    async def _with_middleware(self, handler: dict, obj, kind: str):  # type: ignore[override]
        data: dict = {}
        skip = False
        for m in self.middlewares:
            if m["update_types"] is None or kind in m["update_types"]:
                r = m["function"](self, obj)
                if inspect.isawaitable(r):
                    await r
        done: List[BaseMiddleware] = []
        if self.use_class_middlewares:
            for cm in self.class_middlewares:
                if cm.update_types is None or kind in cm.update_types:
                    r = cm.pre_process(obj, data)
                    if inspect.isawaitable(r):
                        r = await r
                    done.append(cm)
                    if isinstance(r, CancelUpdate):
                        return
                    if isinstance(r, SkipHandler):
                        skip = True
        error: Optional[BaseException] = None
        try:
            if not skip:
                r = handler["function"](obj, self) if handler.get("pass_bot") else handler["function"](obj)
                if inspect.isawaitable(r):
                    await r
        except Exception as e:  # noqa: BLE001
            error = e
            raise
        finally:
            for cm in reversed(done):
                r = cm.post_process(obj, data, error)
                if inspect.isawaitable(r):
                    await r

    # polling ---------------------------------------------------------------------------------------------------

    async def skip_updates(self):  # type: ignore[override]
        updates = await self.get_updates(-1, limit=1, timeout=1, long_polling_timeout=0)
        if updates:
            self.last_update_id = updates[-1].update_id
            await self.get_updates(self.last_update_id + 1, timeout=1, long_polling_timeout=0)

    async def polling(self, non_stop: bool = False, skip_pending: bool = False, interval: float = 0,  # type: ignore[override]
                      timeout: int = 20, long_polling_timeout: int = 20, logger_level: int = logging.ERROR,
                      allowed_updates: Optional[List[str]] = None, **kwargs):
        """Asks the server for updates and runs the handlers; ``stop_polling()`` ends it."""
        self.loop = asyncio.get_running_loop()
        if skip_pending or self.skip_pending:
            await self.skip_updates()
        logger.setLevel(logger_level)
        self._stop.clear()
        failures = 0
        while not self._stop.is_set():
            try:
                updates = await self.get_updates(offset=self.last_update_id + 1, allowed_updates=allowed_updates,
                                                 timeout=timeout, long_polling_timeout=long_polling_timeout)
                failures = 0
                if updates:
                    self.process_new_updates(updates)
            except apihelper.ApiTelegramException as e:
                if e.error_code == 401 or not non_stop and e.error_code != 429:
                    raise
                if e.error_code == 429:
                    await asyncio.sleep(e.parameters.get("retry_after", 1))
                    continue
                failures += 1
                logger.error("getUpdates: %s", e.description)
                await asyncio.sleep(min(2 * failures, 30))
            except Exception as e:  # noqa: BLE001
                if not non_stop:
                    raise
                failures += 1
                logger.error("polling failed: %s", e)
                await asyncio.sleep(min(2 * failures, 30))
            if interval:
                await asyncio.sleep(interval)

    async def infinity_polling(self, timeout: int = 20, skip_pending: bool = False, long_polling_timeout: int = 20,  # type: ignore[override]
                               logger_level: int = logging.ERROR, allowed_updates: Optional[List[str]] = None,
                               *args, **kwargs):
        skip = skip_pending
        self._stop.clear()
        while not self._stop.is_set():
            try:
                await self.polling(non_stop=True, skip_pending=skip, timeout=timeout,
                                   long_polling_timeout=long_polling_timeout, logger_level=logger_level,
                                   allowed_updates=allowed_updates)
            except apihelper.ApiTelegramException as e:
                if e.error_code == 401:
                    raise
                logger.error("polling: %s", e)
            except Exception as e:  # noqa: BLE001
                logger.error("polling failed: %s", e)
            skip = False
            if not self._stop.is_set():
                await asyncio.sleep(3)

    # the few methods that call other API methods --------------------------------------------------------------

    async def reply_to(self, message: types.Message, text: str, **kwargs) -> types.Message:  # type: ignore[override]
        return await self.send_message(message.chat.id, text, reply_to_message_id=message.message_id, **kwargs)

    async def get_file_url(self, file_id: str) -> str:  # type: ignore[override]
        return apihelper.file_url(self.base_url, self.token, (await self.get_file(file_id)).file_path)

    async def get_me(self) -> types.User:  # type: ignore[override]
        loop = asyncio.get_running_loop()
        self._me = await loop.run_in_executor(None, functools.partial(TimbaBot.get_me, self))
        return self._me


for _name in _API:
    if _name != "get_me":
        setattr(AsyncTimbaBot, _name, _awaitable(_name))
del _name
