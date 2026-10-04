# -*- coding: utf-8 -*-
"""
The HTTP layer: one function that calls a Bot API method and turns errors into exceptions.

The address of the server is ``API_URL`` (the environment variable ``TIMBAGRAM_URL``, ``http://localhost:3000`` by
default); a bot can have its own with ``TimbaBot(token, base_url="https://…")``. The methods live at
``<server>/bot<token>/<method>`` and the files at ``<server>/file/bot<token>/<path>``.
"""
import io
import json
import logging
import os
import threading
import time
from typing import Any, Dict, Optional

import requests

from . import types

logger = logging.getLogger("timbabot")

API_URL = os.environ.get("TIMBAGRAM_URL", "http://localhost:3000").rstrip("/")

proxy = None
CONNECT_TIMEOUT = 15
READ_TIMEOUT = 30
LONG_POLLING_TIMEOUT = 10
#: pause and tries of a call that failed on the network (connection errors only)
RETRY_ON_ERROR = False
RETRY_TIMEOUT = 2
MAX_RETRIES = 15
#: wait ``retry_after`` and repeat a call the server answered with 429
RETRY_ON_429 = True

_thread_local = threading.local()


class ApiException(Exception):
    """Base of everything this module raises."""

    def __init__(self, msg: str, function_name: str, result):
        super().__init__(f"A request to the Bot API failed. {msg}")
        self.function_name = function_name
        self.result = result


class ApiHTTPException(ApiException):
    """The server did not answer with a valid Bot API response (a proxy error page, a wrong address…)."""

    def __init__(self, function_name: str, result):
        super().__init__(
            f"The server returned HTTP {result.status_code}. Response body:\n[{result.text}]", function_name, result)


class ApiInvalidJSONException(ApiException):
    def __init__(self, function_name: str, result):
        super().__init__(f"The server returned an invalid JSON. Response body:\n[{result.text}]", function_name, result)


class ApiTelegramException(ApiException):
    """The server said ``ok: false``: ``error_code`` is the HTTP status, ``description`` the reason."""

    def __init__(self, function_name: str, result, result_json: dict):
        super().__init__(
            f"Error code: {result_json.get('error_code')}. Description: {result_json.get('description')}",
            function_name, result)
        self.result_json = result_json
        self.error_code: int = result_json.get("error_code", 0)
        self.description: str = result_json.get("description", "")
        self.parameters: dict = result_json.get("parameters") or {}


#: the same exception under a name that does not mention Telegram
ApiBotException = ApiTelegramException


def _session() -> requests.Session:
    s = getattr(_thread_local, "session", None)
    if s is None:
        s = requests.Session()
        if proxy:
            s.proxies.update(proxy)
        _thread_local.session = s
    return s


def method_url(base_url: Optional[str], token: str, method: str) -> str:
    return f"{(base_url or API_URL).rstrip('/')}/bot{token}/{method}"


def file_url(base_url: Optional[str], token: str, file_path: str) -> str:
    return f"{(base_url or API_URL).rstrip('/')}/file/bot{token}/{file_path}"


def _encode(value: Any) -> str:
    """A parameter of a form: objects as JSON, booleans as true/false."""
    if isinstance(value, bool):
        return "true" if value else "false"
    if isinstance(value, (str, int, float)):
        return str(value)
    if hasattr(value, "to_json"):
        return value.to_json()
    return json.dumps(value, default=lambda o: o.to_dict() if hasattr(o, "to_dict") else str(o))


def call(token: str, method: str, params: Optional[Dict[str, Any]] = None, files: Optional[Dict[str, Any]] = None,
         base_url: Optional[str] = None, timeout: Optional[float] = None) -> Any:
    """Calls a method and returns its ``result``. Raises ``ApiTelegramException`` when the server says no."""
    url = method_url(base_url, token, method)
    data = {k: _encode(v) for k, v in (params or {}).items() if v is not None}
    read_timeout = READ_TIMEOUT
    if "timeout" in data:
        # a long poll: wait for the server's timeout, and a bit more
        read_timeout = max(READ_TIMEOUT, float(data["timeout"]) + 10)
    if timeout is not None:
        read_timeout = timeout
    attempts = 0
    while True:
        attempts += 1
        try:
            response = _session().post(url, data=data, files=_files(files), timeout=(CONNECT_TIMEOUT, read_timeout))
        except (requests.exceptions.ConnectionError, requests.exceptions.Timeout):
            if RETRY_ON_ERROR and attempts <= MAX_RETRIES:
                logger.info("%s failed on the network, trying again in %s s", method, RETRY_TIMEOUT)
                time.sleep(RETRY_TIMEOUT)
                continue
            raise
        try:
            result = response.json()
        except ValueError:
            if response.status_code >= 400:
                raise ApiHTTPException(method, response)
            raise ApiInvalidJSONException(method, response)
        if not isinstance(result, dict) or "ok" not in result:
            raise ApiHTTPException(method, response)
        if result["ok"]:
            return result.get("result")
        if result.get("error_code") == 429 and RETRY_ON_429 and attempts <= 3:
            wait = (result.get("parameters") or {}).get("retry_after", 1)
            logger.info("%s: too many requests, waiting %s s", method, wait)
            time.sleep(wait)
            _rewind(files)
            continue
        raise ApiTelegramException(method, response, result)


def _files(files: Optional[Dict[str, Any]]):
    if not files:
        return None
    return {name: _file_tuple(f) for name, f in files.items()}


def _rewind(files):
    for f in (files or {}).values():
        data = f[1] if isinstance(f, tuple) else f
        if hasattr(data, "seek"):
            try:
                data.seek(0)
            except Exception:  # noqa: BLE001
                pass


def _file_tuple(f):
    """What ``requests`` wants for a file: ``(name, data)``."""
    if isinstance(f, types.InputFile):
        return f.file_name or "file", f.file
    if isinstance(f, tuple):
        return f
    if isinstance(f, (bytes, bytearray)):
        return "file", bytes(f)
    name = getattr(f, "name", None)
    return (os.path.basename(name) if isinstance(name, str) else "file"), f


def download(token: str, file_path: str, base_url: Optional[str] = None) -> bytes:
    """The content of a file by the ``file_path`` ``get_file`` returned."""
    response = _session().get(file_url(base_url, token, file_path), timeout=(CONNECT_TIMEOUT, 300))
    if response.status_code != 200:
        try:
            raise ApiTelegramException("download", response, response.json())
        except ValueError:
            raise ApiHTTPException("download", response)
    return response.content


def to_stream(data) -> io.BytesIO:
    return io.BytesIO(data)
