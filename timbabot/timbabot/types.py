# -*- coding: utf-8 -*-
"""
Types of the TimbaGram Bot API, named and shaped like pyTelegramBotAPI's ``telebot.types``.

Everything the server sends (``Message``, ``User``, ``CallbackQuery``, ``Poll``…) is read with ``de_json``;
everything a bot sends as a parameter (keyboards, input media, poll options…) is written with ``to_json``.
Fields a message does not have are ``None``, so ``message.photo`` never raises.
"""
import copy
import json
from typing import Any, Callable, Dict, List, Optional, Union

# ---------------------------------------------------------------------------------------------------------------------
# bases
# ---------------------------------------------------------------------------------------------------------------------


class Dictionaryable:
    """Something that can become a dict."""

    def to_dict(self) -> dict:
        raise NotImplementedError


class JsonSerializable:
    """Something that can become JSON (what goes into a request)."""

    def to_json(self) -> str:
        raise NotImplementedError


class JsonDeserializable:
    """Something that can be made of JSON (what the server answers)."""

    @classmethod
    def de_json(cls, json_string):
        raise NotImplementedError

    @staticmethod
    def check_json(json_type, dict_copy=True):
        """A dict or a JSON string -> a dict."""
        if isinstance(json_type, dict):
            return copy.copy(json_type) if dict_copy else json_type
        if isinstance(json_type, str):
            return json.loads(json_type)
        raise ValueError("json_type should be a json dict or string.")

    def __str__(self):
        d = {}
        for k, v in self.__dict__.items():
            if k == "json":
                continue
            if isinstance(v, (JsonDeserializable, Dictionaryable)):
                d[k] = str(v)
            else:
                d[k] = v
        return str(d)


def _list_of(cls):
    return lambda value: [cls.de_json(v) for v in value]


class _Model(JsonDeserializable):
    """
    A type read from JSON: the attributes of ``_fields`` are ``None`` unless the server sent them, keys of
    ``_nested`` become objects, ``_rename`` changes names (``from`` -> ``from_user``). Unknown keys are kept
    as attributes, so a field added to the server later is already there. ``json`` is the raw dict.
    """

    _fields: tuple = ()
    _nested: Dict[str, Callable[[Any], Any]] = {}
    _rename: Dict[str, str] = {"from": "from_user"}

    def __init__(self, **kwargs):
        for name in self._fields:
            setattr(self, name, None)
        for k, v in kwargs.items():
            setattr(self, self._rename.get(k, k), v)
        self.json = kwargs

    @classmethod
    def de_json(cls, json_string):
        if json_string is None:
            return None
        obj = cls.check_json(json_string)
        inst = cls.__new__(cls)
        for name in cls._fields:
            setattr(inst, name, None)
        for key, value in obj.items():
            conv = cls._nested.get(key)
            if conv is not None and value is not None:
                value = conv(value)
            setattr(inst, cls._rename.get(key, key), value)
        inst.json = obj
        inst._after_load()
        return inst

    def _after_load(self):
        pass

    def to_dict(self) -> dict:
        return dict(self.json)

    def to_json(self) -> str:
        return json.dumps(self.to_dict())


# ---------------------------------------------------------------------------------------------------------------------
# people and chats
# ---------------------------------------------------------------------------------------------------------------------


class User(_Model):
    _fields = (
        "id", "is_bot", "first_name", "last_name", "username", "language_code", "is_premium",
        "can_join_groups", "can_read_all_group_messages", "supports_inline_queries",
    )

    @property
    def full_name(self) -> str:
        return " ".join(x for x in (self.first_name, self.last_name) if x)


class ChatPermissions(_Model, JsonSerializable):
    _fields = (
        "can_send_messages", "can_send_audios", "can_send_documents", "can_send_photos", "can_send_videos",
        "can_send_polls", "can_invite_users", "can_pin_messages",
    )

    def __init__(self, can_send_messages=None, can_send_audios=None, can_send_documents=None, can_send_photos=None,
                 can_send_videos=None, can_send_polls=None, can_invite_users=None, can_pin_messages=None, **kwargs):
        super().__init__(
            can_send_messages=can_send_messages, can_send_audios=can_send_audios, can_send_documents=can_send_documents,
            can_send_photos=can_send_photos, can_send_videos=can_send_videos, can_send_polls=can_send_polls,
            can_invite_users=can_invite_users, can_pin_messages=can_pin_messages, **kwargs)

    def to_dict(self) -> dict:
        return {k: v for k, v in self.json.items() if v is not None}


class Chat(_Model):
    """``type`` is ``private``, ``group``, ``supergroup`` (a public group) or ``channel``."""

    _fields = (
        "id", "type", "title", "username", "first_name", "last_name", "description", "bio", "invite_link",
        "pinned_message", "permissions", "slow_mode_delay", "max_reaction_count",
    )
    _nested = {
        "permissions": lambda v: ChatPermissions.de_json(v),
        "pinned_message": lambda v: Message.de_json(v),
    }


class MessageEntity(_Model, JsonSerializable):
    """``bold``, ``italic``, ``code``, ``pre``, ``text_link``, ``strikethrough``, ``spoiler``, ``blockquote``,
    ``bot_command``, ``mention``, ``url``, ``hashtag``."""

    _fields = ("type", "offset", "length", "url", "language", "user")
    _nested = {"user": lambda v: User.de_json(v)}

    def __init__(self, type=None, offset=None, length=None, url=None, user=None, language=None, **kwargs):
        super().__init__(type=type, offset=offset, length=length, url=url, user=user, language=language, **kwargs)

    def to_dict(self) -> dict:
        out = {"type": self.type, "offset": self.offset, "length": self.length}
        if self.url:
            out["url"] = self.url
        if self.language:
            out["language"] = self.language
        return out

    @staticmethod
    def to_list_of_dicts(entity_list) -> Optional[list]:
        if not entity_list:
            return None
        return [e.to_dict() if isinstance(e, MessageEntity) else dict(e) for e in entity_list]


# ---------------------------------------------------------------------------------------------------------------------
# files
# ---------------------------------------------------------------------------------------------------------------------


class PhotoSize(_Model):
    _fields = ("file_id", "file_unique_id", "width", "height", "file_size")


class File(_Model):
    _fields = ("file_id", "file_unique_id", "file_size", "file_path")


class Document(_Model):
    _fields = ("file_id", "file_unique_id", "file_name", "mime_type", "file_size")


class Video(_Model):
    _fields = ("file_id", "file_unique_id", "width", "height", "duration", "file_name", "mime_type", "file_size")


class Animation(Video):
    pass


class Voice(_Model):
    _fields = ("file_id", "file_unique_id", "duration", "mime_type", "file_size")


class Audio(_Model):
    _fields = ("file_id", "file_unique_id", "duration", "performer", "title", "file_name", "mime_type", "file_size")


class VideoNote(_Model):
    """A round video («кружок»); ``length`` is its side in pixels."""

    _fields = ("file_id", "file_unique_id", "length", "duration", "file_size")


class Sticker(_Model):
    """``file_id`` is ``tg:happy`` for a built-in smiley, or the id of the picture of a user's sticker."""

    _fields = ("file_id", "file_unique_id", "type", "width", "height", "is_animated", "is_video", "emoji", "set_name")


class MessageID(_Model):
    """What ``copy_message`` answers: the id of the new message."""

    _fields = ("message_id",)


class UserProfilePhotos(_Model):
    _fields = ("total_count", "photos")
    _nested = {"photos": lambda v: [[PhotoSize.de_json(p) for p in row] for row in v]}


# ---------------------------------------------------------------------------------------------------------------------
# polls and checklists
# ---------------------------------------------------------------------------------------------------------------------


class PollOption(_Model):
    _fields = ("text", "voter_count")


class Poll(_Model):
    _fields = (
        "id", "question", "options", "total_voter_count", "is_closed", "is_anonymous", "type",
        "allows_multiple_answers", "correct_option_id", "explanation", "open_period", "close_date",
    )
    _nested = {"options": _list_of(PollOption)}


class PollAnswer(_Model):
    """A person voted in a poll that is not anonymous. ``option_ids`` is empty when the vote was taken back."""

    _fields = ("poll_id", "user", "option_ids", "voter_chat")
    _nested = {"user": lambda v: User.de_json(v)}
    _rename = {"from": "user"}


class ChecklistTask(_Model):
    _fields = ("id", "text", "completed_by_user", "completion_date")
    _nested = {"completed_by_user": lambda v: User.de_json(v)}


class Checklist(_Model):
    _fields = ("title", "tasks", "others_can_add_tasks", "others_can_mark_tasks_as_done")
    _nested = {"tasks": _list_of(ChecklistTask)}


class ChecklistTasksDone(_Model):
    """Somebody ticked (or unticked) tasks of a checklist the bot sent."""

    _fields = ("checklist_message", "marked_as_done_task_ids", "marked_as_not_done_task_ids")
    _nested = {"checklist_message": lambda v: Message.de_json(v)}


class ChecklistTasksAdded(_Model):
    _fields = ("checklist_message", "tasks")
    _nested = {"checklist_message": lambda v: Message.de_json(v), "tasks": _list_of(ChecklistTask)}


class InputPollOption(Dictionaryable, JsonSerializable):
    def __init__(self, text: str, **kwargs):
        self.text = text

    def to_dict(self) -> dict:
        return {"text": self.text}

    def to_json(self) -> str:
        return json.dumps(self.to_dict())


class LabeledPrice(Dictionaryable, JsonSerializable):
    """A line of an invoice (``send_invoice(prices=[...])``); the invoice costs the sum of its lines."""

    def __init__(self, label: str, amount: int, **kwargs):
        self.label = label
        self.amount = amount

    def to_dict(self) -> dict:
        return {"label": self.label, "amount": self.amount}

    def to_json(self) -> str:
        return json.dumps(self.to_dict())


class InputChecklistTask(Dictionaryable, JsonSerializable):
    def __init__(self, id: int, text: str, **kwargs):
        self.id = id
        self.text = text

    def to_dict(self) -> dict:
        return {"id": self.id, "text": self.text}

    def to_json(self) -> str:
        return json.dumps(self.to_dict())


class InputChecklist(Dictionaryable, JsonSerializable):
    """A checklist to send: a title and tasks (``InputChecklistTask`` or plain strings)."""

    def __init__(self, title: str, tasks: List[Union["InputChecklistTask", str]], others_can_add_tasks: Optional[bool] = None,
                 others_can_mark_tasks_as_done: Optional[bool] = None, **kwargs):
        self.title = title
        self.tasks = tasks
        self.others_can_add_tasks = others_can_add_tasks
        self.others_can_mark_tasks_as_done = others_can_mark_tasks_as_done

    def to_dict(self) -> dict:
        tasks = []
        for i, t in enumerate(self.tasks, 1):
            tasks.append(t.to_dict() if isinstance(t, InputChecklistTask) else {"id": i, "text": str(t)})
        out: Dict[str, Any] = {"title": self.title, "tasks": tasks}
        if self.others_can_add_tasks is not None:
            out["others_can_add_tasks"] = self.others_can_add_tasks
        if self.others_can_mark_tasks_as_done is not None:
            out["others_can_mark_tasks_as_done"] = self.others_can_mark_tasks_as_done
        return out

    def to_json(self) -> str:
        return json.dumps(self.to_dict())


# ---------------------------------------------------------------------------------------------------------------------
# reactions
# ---------------------------------------------------------------------------------------------------------------------


class ReactionType(_Model, JsonSerializable):
    _fields = ("type",)


class ReactionTypeEmoji(ReactionType):
    _fields = ("type", "emoji")

    def __init__(self, emoji: Optional[str] = None, **kwargs):
        super().__init__(type="emoji", emoji=emoji, **kwargs)

    def to_dict(self) -> dict:
        return {"type": "emoji", "emoji": self.emoji}


def _reaction(value):
    return ReactionTypeEmoji.de_json(value) if value.get("type") == "emoji" else ReactionType.de_json(value)


class MessageReactionUpdated(_Model):
    """A person reacted to a message (ask for ``message_reaction`` in ``allowed_updates``)."""

    _fields = ("chat", "message_id", "user", "actor_chat", "date", "old_reaction", "new_reaction")
    _nested = {
        "chat": lambda v: Chat.de_json(v),
        "user": lambda v: User.de_json(v),
        "actor_chat": lambda v: Chat.de_json(v),
        "old_reaction": lambda v: [_reaction(x) for x in v],
        "new_reaction": lambda v: [_reaction(x) for x in v],
    }


# ---------------------------------------------------------------------------------------------------------------------
# chat members
# ---------------------------------------------------------------------------------------------------------------------


class ChatMember(_Model):
    """``status``: creator, administrator, member, restricted, left, kicked."""

    _fields = (
        "user", "status", "custom_title", "is_anonymous", "can_be_edited", "can_manage_chat", "can_delete_messages",
        "can_restrict_members", "can_promote_members", "can_change_info", "can_invite_users", "can_post_messages",
        "can_edit_messages", "can_pin_messages", "is_member", "can_send_messages", "until_date",
    )
    _nested = {"user": lambda v: User.de_json(v)}


class ChatMemberUpdated(_Model):
    """The bot was added to a group, removed from it, or blocked by a person (``my_chat_member``)."""

    _fields = ("chat", "from_user", "date", "old_chat_member", "new_chat_member")
    _nested = {
        "chat": lambda v: Chat.de_json(v),
        "from": lambda v: User.de_json(v),
        "old_chat_member": lambda v: ChatMember.de_json(v),
        "new_chat_member": lambda v: ChatMember.de_json(v),
    }


# ---------------------------------------------------------------------------------------------------------------------
# messages
# ---------------------------------------------------------------------------------------------------------------------


class MessageOrigin(_Model):
    _fields = ("type", "date", "sender_user", "sender_user_name", "chat", "author_signature")
    _nested = {"sender_user": lambda v: User.de_json(v), "chat": lambda v: Chat.de_json(v)}


class InlineKeyboardButton(Dictionaryable, JsonSerializable, JsonDeserializable):
    """A button under a message. Exactly one of ``url``, ``callback_data``, ``web_app`` (opens the address)
    and ``copy_text`` is set."""

    def __init__(self, text: str, url: Optional[str] = None, callback_data: Optional[str] = None, web_app=None,
                 copy_text: Optional[Union[str, dict, "CopyTextButton"]] = None, **kwargs):
        self.text = text
        self.url = url
        self.callback_data = callback_data
        self.web_app = web_app
        self.copy_text = copy_text

    @classmethod
    def de_json(cls, json_string):
        obj = cls.check_json(json_string)
        copy_text = obj.get("copy_text")
        return cls(obj["text"], url=obj.get("url"), callback_data=obj.get("callback_data"),
                   web_app=obj.get("web_app"), copy_text=copy_text.get("text") if isinstance(copy_text, dict) else copy_text)

    def to_dict(self) -> dict:
        out: Dict[str, Any] = {"text": self.text}
        if self.url:
            out["url"] = self.url
        if self.callback_data:
            out["callback_data"] = self.callback_data
        if self.web_app:
            out["web_app"] = self.web_app.to_dict() if hasattr(self.web_app, "to_dict") else self.web_app
        if self.copy_text:
            ct = self.copy_text
            out["copy_text"] = ct.to_dict() if hasattr(ct, "to_dict") else ct if isinstance(ct, dict) else {"text": ct}
        return out

    def to_json(self) -> str:
        return json.dumps(self.to_dict())


class CopyTextButton(Dictionaryable):
    def __init__(self, text: str, **kwargs):
        self.text = text

    def to_dict(self) -> dict:
        return {"text": self.text}


class WebAppInfo(Dictionaryable):
    def __init__(self, url: str, **kwargs):
        self.url = url

    def to_dict(self) -> dict:
        return {"url": self.url}


class InlineKeyboardMarkup(Dictionaryable, JsonSerializable, JsonDeserializable):
    """The buttons under a message::

        markup = InlineKeyboardMarkup(row_width=2)
        markup.add(InlineKeyboardButton("Yes", callback_data="yes"), InlineKeyboardButton("No", callback_data="no"))
    """

    max_row_keys = 8

    def __init__(self, keyboard: Optional[List[List[InlineKeyboardButton]]] = None, row_width: int = 3):
        self.row_width = row_width
        self.keyboard: List[List[InlineKeyboardButton]] = keyboard if keyboard is not None else []

    @classmethod
    def de_json(cls, json_string):
        obj = cls.check_json(json_string)
        rows = [[InlineKeyboardButton.de_json(b) for b in row] for row in obj.get("inline_keyboard", [])]
        return cls(keyboard=rows)

    def add(self, *args, row_width: Optional[int] = None):
        """Adds buttons, ``row_width`` in a row."""
        width = row_width or self.row_width
        if width > self.max_row_keys:
            width = self.max_row_keys
        for i in range(0, len(args), width):
            self.keyboard.append(list(args[i:i + width]))
        return self

    def row(self, *args):
        """Adds one row of buttons."""
        self.keyboard.append(list(args))
        return self

    def to_dict(self) -> dict:
        return {"inline_keyboard": [[b.to_dict() for b in row] for row in self.keyboard]}

    def to_json(self) -> str:
        return json.dumps(self.to_dict())


class KeyboardButton(Dictionaryable, JsonSerializable):
    """A button of the keyboard under the input field: a tap sends its text as a message."""

    def __init__(self, text: str, **kwargs):
        self.text = text
        self.extra = kwargs

    def to_dict(self) -> dict:
        out: Dict[str, Any] = {"text": self.text}
        out.update({k: v for k, v in self.extra.items() if v is not None})
        return out

    def to_json(self) -> str:
        return json.dumps(self.to_dict())


class ReplyKeyboardMarkup(Dictionaryable, JsonSerializable):
    """A keyboard under the input field::

        markup = ReplyKeyboardMarkup(resize_keyboard=True)
        markup.add("Yes", "No")
    """

    max_row_keys = 12

    def __init__(self, resize_keyboard: Optional[bool] = None, one_time_keyboard: Optional[bool] = None,
                 selective: Optional[bool] = None, row_width: int = 3, input_field_placeholder: Optional[str] = None,
                 is_persistent: Optional[bool] = None):
        self.resize_keyboard = resize_keyboard
        self.one_time_keyboard = one_time_keyboard
        self.selective = selective
        self.row_width = row_width
        self.input_field_placeholder = input_field_placeholder
        self.is_persistent = is_persistent
        self.keyboard: List[List[Union[KeyboardButton, str, dict]]] = []

    def add(self, *args, row_width: Optional[int] = None):
        width = row_width or self.row_width
        if width > self.max_row_keys:
            width = self.max_row_keys
        for i in range(0, len(args), width):
            self.keyboard.append(list(args[i:i + width]))
        return self

    def row(self, *args):
        self.keyboard.append(list(args))
        return self

    def to_dict(self) -> dict:
        rows = []
        for row in self.keyboard:
            rows.append([b.to_dict() if isinstance(b, KeyboardButton) else b for b in row])
        out: Dict[str, Any] = {"keyboard": rows}
        for k in ("resize_keyboard", "one_time_keyboard", "selective", "input_field_placeholder", "is_persistent"):
            v = getattr(self, k)
            if v is not None:
                out[k] = v
        return out

    def to_json(self) -> str:
        return json.dumps(self.to_dict())


class ReplyKeyboardRemove(Dictionaryable, JsonSerializable):
    """Takes the keyboard under the input field away."""

    def __init__(self, selective: Optional[bool] = None):
        self.selective = selective

    def to_dict(self) -> dict:
        out: Dict[str, Any] = {"remove_keyboard": True}
        if self.selective is not None:
            out["selective"] = self.selective
        return out

    def to_json(self) -> str:
        return json.dumps(self.to_dict())


class ForceReply(Dictionaryable, JsonSerializable):
    """The app prepares an answer to the bot's message."""

    def __init__(self, selective: Optional[bool] = None, input_field_placeholder: Optional[str] = None):
        self.selective = selective
        self.input_field_placeholder = input_field_placeholder

    def to_dict(self) -> dict:
        out: Dict[str, Any] = {"force_reply": True}
        if self.selective is not None:
            out["selective"] = self.selective
        if self.input_field_placeholder:
            out["input_field_placeholder"] = self.input_field_placeholder
        return out

    def to_json(self) -> str:
        return json.dumps(self.to_dict())


class ReplyParameters(Dictionaryable, JsonSerializable):
    def __init__(self, message_id: int, chat_id: Optional[Union[int, str]] = None,
                 allow_sending_without_reply: Optional[bool] = None, **kwargs):
        self.message_id = message_id
        self.chat_id = chat_id
        self.allow_sending_without_reply = allow_sending_without_reply

    def to_dict(self) -> dict:
        out: Dict[str, Any] = {"message_id": self.message_id}
        if self.chat_id is not None:
            out["chat_id"] = self.chat_id
        if self.allow_sending_without_reply is not None:
            out["allow_sending_without_reply"] = self.allow_sending_without_reply
        return out

    def to_json(self) -> str:
        return json.dumps(self.to_dict())


class LinkPreviewOptions(Dictionaryable, JsonSerializable):
    """Accepted for compatibility with Telegram code; the app builds link cards by itself."""

    def __init__(self, is_disabled: Optional[bool] = None, **kwargs):
        self.is_disabled = is_disabled

    def to_dict(self) -> dict:
        return {} if self.is_disabled is None else {"is_disabled": self.is_disabled}

    def to_json(self) -> str:
        return json.dumps(self.to_dict())


class Invoice(_Model):
    """A bill in ТК (``send_invoice``). ``status``: ``pending``, ``paid``, ``cancelled``, ``refunded`` or ``expired``."""

    _fields = (
        "invoice_id", "title", "description", "currency", "total_amount", "invoice_payload", "status", "date",
        "expire_date", "paid_date", "chat_id", "message_id",
    )


class SuccessfulPayment(_Model):
    """A person paid an invoice (``content_type == "successful_payment"``): the amount and your own ``invoice_payload``."""

    _fields = ("currency", "total_amount", "invoice_id", "invoice_payload")


class Balance(_Model):
    """``get_my_balance`` / ``get_user_balance``: ``balance`` is -1 and ``infinite`` true for an account that never runs out."""

    _fields = ("balance", "infinite", "currency", "wallet", "user_id")


class CoinTransaction(_Model):
    """One line of the bot's till (``get_my_transactions``): ``type`` is payment, refund, payout or withdraw; ``amount`` is signed."""

    _fields = ("id", "type", "amount", "date", "user", "invoice_id", "comment")
    _nested = {"user": lambda v: User.de_json(v)}


class Message(_Model):
    """
    A message. ``content_type`` tells what is in it: ``text``, ``photo``, ``video``, ``document``, ``audio``, ``voice``,
    ``video_note``, ``animation``, ``sticker``, ``poll``, ``checklist``, ``new_chat_members``, ``left_chat_member``,
    ``checklist_tasks_done``, ``checklist_tasks_added``, ``invoice`` (an invoice the bot sent) and
    ``successful_payment`` (a person paid one).

    An album is one message: ``photo``/``video`` hold the first picture, ``attachments`` lists them all
    and ``media_group_id`` is set.
    """

    _fields = (
        "message_id", "from_user", "sender_chat", "date", "edit_date", "chat", "forward_origin", "forward_date",
        "reply_to_message", "text", "entities", "caption", "caption_entities", "photo", "video", "document", "audio",
        "voice", "video_note", "animation", "sticker", "poll", "checklist", "media_group_id", "attachments",
        "new_chat_members", "left_chat_member", "checklist_tasks_done", "checklist_tasks_added", "reply_markup",
        "message_thread_id", "invoice", "successful_payment",
    )
    _nested = {
        "from": lambda v: User.de_json(v),
        "sender_chat": lambda v: Chat.de_json(v),
        "chat": lambda v: Chat.de_json(v),
        "forward_origin": lambda v: MessageOrigin.de_json(v),
        "reply_to_message": lambda v: Message.de_json(v),
        "entities": _list_of(MessageEntity),
        "caption_entities": _list_of(MessageEntity),
        "photo": _list_of(PhotoSize),
        "video": lambda v: Video.de_json(v),
        "document": lambda v: Document.de_json(v),
        "audio": lambda v: Audio.de_json(v),
        "voice": lambda v: Voice.de_json(v),
        "video_note": lambda v: VideoNote.de_json(v),
        "animation": lambda v: Animation.de_json(v),
        "sticker": lambda v: Sticker.de_json(v),
        "poll": lambda v: Poll.de_json(v),
        "checklist": lambda v: Checklist.de_json(v),
        "new_chat_members": _list_of(User),
        "left_chat_member": lambda v: User.de_json(v),
        "checklist_tasks_done": lambda v: ChecklistTasksDone.de_json(v),
        "checklist_tasks_added": lambda v: ChecklistTasksAdded.de_json(v),
        "reply_markup": lambda v: InlineKeyboardMarkup.de_json(v),
        "invoice": lambda v: Invoice.de_json(v),
        "successful_payment": lambda v: SuccessfulPayment.de_json(v),
    }

    _CONTENT = (
        "successful_payment", "invoice", "text", "audio", "document", "animation", "photo", "sticker", "video", "video_note", "voice", "poll",
        "checklist", "new_chat_members", "left_chat_member", "checklist_tasks_done", "checklist_tasks_added",
    )

    def _after_load(self):
        self.content_type = "unknown"
        for name in self._CONTENT:
            if getattr(self, name, None) is not None:
                self.content_type = name
                break
        # the first attachment of an album is the usual field; the others are in "attachments"
        if self.attachments:
            self.attachments = [_attachment(a) for a in self.attachments]

    @property
    def html_text(self) -> Optional[str]:
        """The text with its entities as HTML (what ``parse_mode='HTML'`` reads)."""
        from . import util
        return util.apply_html_entities(self.text, self.entities) if self.text is not None else None

    @property
    def html_caption(self) -> Optional[str]:
        from . import util
        return util.apply_html_entities(self.caption, self.caption_entities) if self.caption is not None else None


def _attachment(raw: dict):
    for field, cls in (("photo", None), ("video", Video), ("voice", Voice), ("video_note", VideoNote), ("document", Document)):
        if field in raw:
            value = raw[field]
            return PhotoSize.de_json(value[0]) if field == "photo" else cls.de_json(value)
    return raw


class CallbackQuery(_Model):
    """A person pressed a button under a message. Answer it with ``bot.answer_callback_query(call.id)``."""

    _fields = ("id", "from_user", "message", "inline_message_id", "chat_instance", "data", "game_short_name")
    _nested = {"from": lambda v: User.de_json(v), "message": lambda v: Message.de_json(v)}


class Update(_Model):
    _fields = (
        "update_id", "message", "edited_message", "channel_post", "edited_channel_post", "callback_query", "poll",
        "poll_answer", "my_chat_member", "chat_member", "message_reaction",
    )
    _nested = {
        "message": lambda v: Message.de_json(v),
        "edited_message": lambda v: Message.de_json(v),
        "channel_post": lambda v: Message.de_json(v),
        "edited_channel_post": lambda v: Message.de_json(v),
        "callback_query": lambda v: CallbackQuery.de_json(v),
        "poll": lambda v: Poll.de_json(v),
        "poll_answer": lambda v: PollAnswer.de_json(v),
        "my_chat_member": lambda v: ChatMemberUpdated.de_json(v),
        "chat_member": lambda v: ChatMemberUpdated.de_json(v),
        "message_reaction": lambda v: MessageReactionUpdated.de_json(v),
    }


# ---------------------------------------------------------------------------------------------------------------------
# the bot's own settings
# ---------------------------------------------------------------------------------------------------------------------


class BotCommand(_Model, JsonSerializable):
    """A command in the «Меню» of the chat: ``BotCommand("start", "Начать")``."""

    _fields = ("command", "description")

    def __init__(self, command: Optional[str] = None, description: Optional[str] = None, **kwargs):
        super().__init__(command=command, description=description, **kwargs)

    def to_dict(self) -> dict:
        return {"command": self.command, "description": self.description}


class BotName(_Model):
    _fields = ("name",)


class BotDescription(_Model):
    _fields = ("description",)


class BotShortDescription(_Model):
    _fields = ("short_description",)


class WebhookInfo(_Model):
    _fields = (
        "url", "has_custom_certificate", "pending_update_count", "last_error_date", "last_error_message",
        "max_connections", "allowed_updates",
    )


class MenuButton(_Model, JsonSerializable):
    _fields = ("type",)


class MenuButtonCommands(MenuButton):
    def __init__(self, **kwargs):
        super().__init__(type="commands")

    def to_dict(self) -> dict:
        return {"type": "commands"}


class MenuButtonDefault(MenuButton):
    def __init__(self, **kwargs):
        super().__init__(type="default")

    def to_dict(self) -> dict:
        return {"type": "default"}


# ---------------------------------------------------------------------------------------------------------------------
# media to send
# ---------------------------------------------------------------------------------------------------------------------


class InputFile:
    """A file to upload: ``InputFile(open("a.png", "rb"))`` or ``InputFile(bytes, file_name="a.png")``."""

    def __init__(self, file, file_name: Optional[str] = None):
        self._file = file
        self._name = file_name

    @property
    def file(self):
        return self._file

    @property
    def file_name(self) -> Optional[str]:
        if self._name:
            return self._name
        return getattr(self._file, "name", None)


class InputMedia(Dictionaryable, JsonSerializable):
    """One item of an album (``send_media_group``)."""

    type = ""

    def __init__(self, media, caption: Optional[str] = None, parse_mode: Optional[str] = None,
                 caption_entities: Optional[List[MessageEntity]] = None, **kwargs):
        self.media = media
        self.caption = caption
        self.parse_mode = parse_mode
        self.caption_entities = caption_entities
        # a file is sent with the request and named by attach://
        self._attach: Optional[str] = None
        if not isinstance(media, str):
            self._attach = "attach_" + str(id(media))

    def to_dict(self) -> dict:
        out: Dict[str, Any] = {"type": self.type, "media": f"attach://{self._attach}" if self._attach else self.media}
        if self.caption:
            out["caption"] = self.caption
        if self.parse_mode:
            out["parse_mode"] = self.parse_mode
        if self.caption_entities:
            out["caption_entities"] = MessageEntity.to_list_of_dicts(self.caption_entities)
        return out

    def to_json(self) -> str:
        return json.dumps(self.to_dict())

    def file_part(self):
        """``(name, file)`` to upload, or ``None`` when the media is an id or an address."""
        return (self._attach, self.media) if self._attach else None


class InputMediaPhoto(InputMedia):
    type = "photo"


class InputMediaVideo(InputMedia):
    type = "video"

    def __init__(self, media, caption=None, parse_mode=None, caption_entities=None, **kwargs):
        super().__init__(media, caption, parse_mode, caption_entities)


class InputMediaDocument(InputMedia):
    type = "document"


class InputMediaAudio(InputMedia):
    type = "audio"
