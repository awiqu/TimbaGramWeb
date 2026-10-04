# -*- coding: utf-8 -*-
"""
``CallbackData`` of pyTelegramBotAPI: pack values into the ``callback_data`` of a button and read them back::

    item = CallbackData("item", "id", "action")
    button = InlineKeyboardButton("Buy", callback_data=item.new(id=5, action="buy"))     # "item:5:buy"

    bot.add_custom_filter(CallbackDataFilter())
    @bot.callback_query_handler(func=None, config=item.filter(action="buy"))
    def buy(call):
        data = item.parse(call.data)    # {"@": "item", "id": "5", "action": "buy"}
"""
from typing import Dict, Optional

from . import types
from .custom_filters import AdvancedCustomFilter


class CallbackDataFilter:
    """What ``CallbackData.filter`` returns."""

    def __init__(self, factory: "CallbackData", config: Dict[str, str]):
        self.config = config
        self.factory = factory

    def check(self, query: types.CallbackQuery) -> bool:
        try:
            data = self.factory.parse(query.data)
        except ValueError:
            return False
        return all(str(data.get(k)) in (v if isinstance(v, (list, tuple, set)) else [str(v)]) for k, v in self.config.items())


class CallbackData:
    def __init__(self, *parts: str, prefix: str, sep: str = ":"):
        if not isinstance(prefix, str) or not prefix:
            raise ValueError("Prefix can't be empty")
        if sep in prefix:
            raise ValueError(f"Separator {sep!r} can't be used in prefix")
        if not parts:
            raise TypeError("Parts were not passed!")
        self.prefix = prefix
        self.sep = sep
        self._part_names = parts

    def new(self, *args, **kwargs) -> str:
        """The data for a button; its length must stay within 64 bytes."""
        args = list(args)
        data = [self.prefix]
        for part in self._part_names:
            value = kwargs.pop(part, None)
            if value is None:
                if args:
                    value = args.pop(0)
                else:
                    raise ValueError(f"Value for {part!r} was not passed!")
            value = str(value)
            if not value:
                raise ValueError(f"Value for part {part!r} can't be empty!")
            if self.sep in value:
                raise ValueError(f"Symbol {self.sep!r} is defined as the separator and can't be used in parts' values")
            data.append(value)
        if args or kwargs:
            raise TypeError("Too many arguments were passed!")
        callback_data = self.sep.join(data)
        if len(callback_data.encode("utf-8")) > 64:
            raise ValueError("Resulted callback data is too long!")
        return callback_data

    def parse(self, callback_data: str) -> Dict[str, str]:
        """``"item:5:buy"`` -> ``{"@": "item", "id": "5", "action": "buy"}``."""
        prefix, *parts = (callback_data or "").split(self.sep)
        if prefix != self.prefix:
            raise ValueError("Passed callback data can't be parsed with that prefix.")
        if len(parts) != len(self._part_names):
            raise ValueError("Invalid parts count!")
        result = {"@": prefix}
        result.update(zip(self._part_names, parts))
        return result

    def filter(self, **config) -> CallbackDataFilter:
        for k in config:
            if k not in self._part_names:
                raise ValueError(f"Invalid field name {k!r}")
        return CallbackDataFilter(self, config)


class CallbackDataFilterAdvanced(AdvancedCustomFilter):
    """Add it with ``bot.add_custom_filter(CallbackDataFilterAdvanced())`` to use ``config=`` in handlers."""

    key = "config"

    def check(self, call: types.CallbackQuery, config: Optional[CallbackDataFilter]):
        return config.check(call) if config else True
