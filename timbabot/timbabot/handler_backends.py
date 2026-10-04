# -*- coding: utf-8 -*-
"""Next-step handlers, states and middleware (``telebot.handler_backends``)."""
import threading
from typing import Any, Dict, List, Optional, Union


class HandlerBackend:
    """Where handlers waiting for the next message are kept (here: in memory)."""

    def __init__(self, handlers: Optional[Dict[Any, list]] = None):
        self.handlers: Dict[Any, list] = handlers if handlers is not None else {}
        self._lock = threading.Lock()

    def register_handler(self, handler_group_id, handler):
        with self._lock:
            self.handlers.setdefault(handler_group_id, []).append(handler)

    def clear_handlers(self, handler_group_id):
        with self._lock:
            self.handlers.pop(handler_group_id, None)

    def get_handlers(self, handler_group_id):
        with self._lock:
            return self.handlers.pop(handler_group_id, None)


class MemoryHandlerBackend(HandlerBackend):
    pass


class State:
    """One state of a conversation (``name`` is filled in by ``StatesGroup``)."""

    def __init__(self) -> None:
        self.name: Optional[str] = None
        self.group: Optional[type] = None

    def __str__(self) -> str:
        return self.name or ""

    def __repr__(self) -> str:
        return f"<State {self.name}>"


class StatesGroup:
    """A set of states::

        class Form(StatesGroup):
            name = State()
            age = State()
    """

    def __init_subclass__(cls, **kwargs):
        for key, value in list(cls.__dict__.items()):
            if isinstance(value, State):
                value.name = f"{cls.__name__}:{key}"
                value.group = cls


class StateStorageBase:
    def set_state(self, chat_id, user_id, state):
        raise NotImplementedError

    def get_state(self, chat_id, user_id):
        raise NotImplementedError

    def delete_state(self, chat_id, user_id):
        raise NotImplementedError

    def get_data(self, chat_id, user_id):
        raise NotImplementedError

    def set_data(self, chat_id, user_id, key, value):
        raise NotImplementedError

    def reset_data(self, chat_id, user_id):
        raise NotImplementedError


class StateMemoryStorage(StateStorageBase):
    """States and their data of every person in every chat, in memory."""

    def __init__(self) -> None:
        self.data: Dict[Any, Dict[Any, Dict[str, Any]]] = {}
        self._lock = threading.RLock()

    def _entry(self, chat_id, user_id) -> Dict[str, Any]:
        return self.data.setdefault(chat_id, {}).setdefault(user_id, {"state": None, "data": {}})

    def set_state(self, chat_id, user_id, state) -> bool:
        with self._lock:
            self._entry(chat_id, user_id)["state"] = str(state) if state is not None else None
        return True

    def get_state(self, chat_id, user_id):
        with self._lock:
            return self.data.get(chat_id, {}).get(user_id, {}).get("state")

    def delete_state(self, chat_id, user_id) -> bool:
        with self._lock:
            self.data.get(chat_id, {}).pop(user_id, None)
        return True

    def get_data(self, chat_id, user_id) -> Dict[str, Any]:
        with self._lock:
            return dict(self.data.get(chat_id, {}).get(user_id, {}).get("data", {}))

    def set_data(self, chat_id, user_id, key, value) -> bool:
        with self._lock:
            self._entry(chat_id, user_id)["data"][key] = value
        return True

    def reset_data(self, chat_id, user_id) -> bool:
        with self._lock:
            self._entry(chat_id, user_id)["data"] = {}
        return True


class BaseMiddleware:
    """A class middleware (``TimbaBot(token, use_class_middlewares=True)``): ``pre_process`` runs before the handler
    of an update of ``update_types``, ``post_process`` after it. Set ``update_sensitive`` and write
    ``pre_process_message`` and the like to react to one kind only."""

    def __init__(self):
        self.update_types: Optional[List[str]] = None

    def pre_process(self, message, data):
        raise NotImplementedError

    def post_process(self, message, data, exception):
        raise NotImplementedError


class CancelUpdate:
    """Return it from ``pre_process`` to drop the update."""


class SkipHandler:
    """Return it from ``pre_process`` to skip the handler (``post_process`` still runs)."""


class ContextStateStorage:  # source compatibility: ``with bot.retrieve_data(...) as data``
    def __init__(self, bot, chat_id, user_id):
        self.bot = bot
        self.chat_id = chat_id
        self.user_id = user_id
        self.data: Dict[str, Any] = {}

    def __enter__(self):
        self.data = self.bot.state_storage.get_data(self.chat_id, self.user_id)
        return self.data

    def __exit__(self, exc_type, exc_val, exc_tb):
        for k, v in self.data.items():
            self.bot.state_storage.set_data(self.chat_id, self.user_id, k, v)
        return False


StateLike = Union[State, str]
