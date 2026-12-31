"""A small Telegram client. Only the admin's own chat is written to or listened to."""

import json
import logging
import urllib.request

log = logging.getLogger("store-guard")


class Telegram:
    def __init__(self, token: str, chat: str):
        self._token, self.chat, self._offset = token, str(chat), 0

    def _call(self, method: str, wait: float = 15, **body):
        request = urllib.request.Request(
            f"https://api.telegram.org/bot{self._token}/{method}",
            json.dumps(body).encode(),
            {"Content-Type": "application/json"},
        )
        try:
            with urllib.request.urlopen(request, timeout=wait) as r:
                return json.load(r).get("result")
        except (OSError, ValueError) as e:
            # The address holds the token, so only the kind of error is logged.
            log.warning("Telegram %s failed: %s", method, type(e).__name__)
            return None

    @staticmethod
    def _keys(buttons):
        rows = [[{"text": t, "callback_data": d} for t, d in buttons[i : i + 2]] for i in range(0, len(buttons or []), 2)]
        return {"inline_keyboard": rows}

    def send(self, text: str, buttons=None) -> int | None:
        r = self._call("sendMessage", chat_id=self.chat, text=text, reply_markup=self._keys(buttons))
        return r and r["message_id"]

    def edit(self, message: int, text: str, buttons=None) -> None:
        self._call("editMessageText", chat_id=self.chat, message_id=message, text=text, reply_markup=self._keys(buttons))

    def listen(self, on_answer, on_text) -> None:
        """One round of waiting for the admin. Anything from another chat is ignored."""
        for u in self._call("getUpdates", wait=40, offset=self._offset, timeout=25) or []:
            self._offset = u["update_id"] + 1
            query, message = u.get("callback_query"), u.get("message")
            chat = ((query or {}).get("message") or message or {}).get("chat", {}).get("id")
            if str(chat) != self.chat:
                continue
            if query:
                self._call("answerCallbackQuery", callback_query_id=query["id"], text=on_answer(query.get("data", "")))
            elif message.get("text"):
                reply = on_text(message["text"])
                if reply:
                    self.send(reply)
