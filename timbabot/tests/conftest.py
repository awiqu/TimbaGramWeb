import email.parser
import email.policy
import json
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import parse_qs, urlparse

import pytest

import timbabot
from timbabot import apihelper

TOKEN = "123:ABCDEFGHIJKLMNOPQRSTUVWXYZ"


class Call:
    """One request the fake server got."""

    def __init__(self, token, method, fields, files):
        self.token = token
        self.method = method
        self.fields = fields      # form fields (text); objects are JSON strings
        self.files = files        # name -> (filename, content type, bytes)

    def json(self, name):
        return json.loads(self.fields[name])


class FakeServer:
    """A Bot API that answers what the test says: ``server.reply("sendMessage", {...})``."""

    def __init__(self):
        self.calls = []
        self.replies = {}
        self.queue = {}
        self.lock = threading.Lock()
        outer = self

        class Handler(BaseHTTPRequestHandler):
            def log_message(self, *args):
                pass

            def _handle(self):
                url = urlparse(self.path)
                parts = url.path.lstrip("/").split("/")
                length = int(self.headers.get("Content-Length") or 0)
                body = self.rfile.read(length) if length else b""
                fields, files = {}, {}
                ctype = self.headers.get("Content-Type", "")
                if ctype.startswith("multipart/"):
                    msg = email.parser.BytesParser(policy=email.policy.HTTP).parsebytes(
                        b"Content-Type: " + ctype.encode() + b"\r\n\r\n" + body)
                    for part in msg.iter_parts():
                        name = part.get_param("name", header="content-disposition")
                        filename = part.get_filename()
                        payload = part.get_payload(decode=True)
                        if filename is not None:
                            files[name] = (filename, part.get_content_type(), payload)
                        else:
                            fields[name] = payload.decode()
                elif ctype.startswith("application/x-www-form-urlencoded"):
                    fields = {k: v[0] for k, v in parse_qs(body.decode(), keep_blank_values=True).items()}
                if parts[0].startswith("file"):
                    self.send_response(200)
                    self.end_headers()
                    self.wfile.write(b"FILEDATA:" + "/".join(parts[2:]).encode())
                    return
                token = parts[0][3:]
                method = parts[1]
                call = Call(token, method, fields, files)
                with outer.lock:
                    outer.calls.append(call)
                    q = outer.queue.get(method)
                    reply = q.pop(0) if q else outer.replies.get(method, {"ok": True, "result": True})
                if callable(reply):
                    reply = reply(call)
                status = 200 if reply.get("ok") else reply.get("error_code", 400)
                data = json.dumps(reply).encode()
                self.send_response(status)
                self.send_header("Content-Type", "application/json")
                self.send_header("Content-Length", str(len(data)))
                self.end_headers()
                self.wfile.write(data)

            do_POST = _handle
            do_GET = _handle

        self.httpd = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
        self.url = f"http://127.0.0.1:{self.httpd.server_address[1]}"
        self.thread = threading.Thread(target=self.httpd.serve_forever, daemon=True)
        self.thread.start()

    def reply(self, method, result=True, ok=True, **extra):
        """What the method answers from now on."""
        self.replies[method] = {"ok": ok, **({"result": result} if ok else {}), **extra}

    def reply_once(self, method, result=True, ok=True, **extra):
        self.queue.setdefault(method, []).append({"ok": ok, **({"result": result} if ok else {}), **extra})

    def error(self, method, code, description, **extra):
        self.replies[method] = {"ok": False, "error_code": code, "description": description, **extra}

    def calls_of(self, method):
        return [c for c in self.calls if c.method.lower() == method.lower()]

    def last(self, method=None):
        calls = self.calls_of(method) if method else self.calls
        return calls[-1]

    def stop(self):
        self.httpd.shutdown()
        self.httpd.server_close()


@pytest.fixture()
def server():
    s = FakeServer()
    yield s
    s.stop()


@pytest.fixture(autouse=True)
def fake_address(server, monkeypatch):
    """The library always talks to the address in API_URL; the tests send it to the fake server instead."""
    monkeypatch.setattr(apihelper, "API_URL", server.url)


@pytest.fixture()
def bot(server):
    b = timbabot.TimbaBot(TOKEN, threaded=False)
    yield b
    b.stop_polling()


def message_json(text="hi", chat_id=7, user_id=7, message_id=1, **extra):
    return {
        "message_id": message_id,
        "from": {"id": user_id, "is_bot": False, "first_name": "Аня", "username": "anya"},
        "chat": {"id": chat_id, "type": "private" if chat_id > 0 else "group", "first_name": "Аня"},
        "date": 1700000000,
        "text": text,
        **extra,
    }


def update_json(update_id, **kinds):
    return {"update_id": update_id, **kinds}
