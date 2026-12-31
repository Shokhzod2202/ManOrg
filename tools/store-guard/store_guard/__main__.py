"""Runs store-guard: listens to Frigate over MQTT and to the admin over Telegram."""

import json
import logging
import queue
import sys
import threading
import time

import paho.mqtt.client as mqtt

from .config import from_env
from .guard import Guard
from .store import Store
from .telegram import Telegram


def main() -> None:
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(message)s")
    log = logging.getLogger("store-guard")
    config = from_env()
    if not config.telegram_token or not config.telegram_chat:
        sys.exit("Set STORE_GUARD_TELEGRAM_TOKEN and STORE_GUARD_TELEGRAM_CHAT")

    # Everything that changes the store runs on this one thread; the others only hand over work.
    work: queue.Queue = queue.Queue()
    telegram = Telegram(config.telegram_token, config.telegram_chat)
    guard = Guard(config, Store(f"{config.data_dir}/store-guard.db"), telegram)

    def ask(fn, *args):
        answer: queue.Queue = queue.Queue()

        def run() -> None:
            try:
                answer.put(fn(*args, time.time()))
            except Exception:
                log.exception("The admin's message could not be handled")
                answer.put("Sorry, that did not work. Please try again.")

        work.put(run)
        return answer.get()

    def listen() -> None:
        while True:
            try:
                telegram.listen(lambda d: ask(guard.on_answer, d), lambda t: ask(guard.on_text, t))
            except Exception:
                log.exception("Reading the admin's answers failed")
                time.sleep(10)
            time.sleep(1)

    def on_message(_client, _userdata, message) -> None:
        try:
            event = json.loads(message.payload)
        except ValueError:
            return
        work.put(lambda: guard.on_event(event))

    client = mqtt.Client(mqtt.CallbackAPIVersion.VERSION2)
    if config.mqtt_user:
        client.username_pw_set(config.mqtt_user, config.mqtt_password)
    client.on_connect = lambda c, *_: (log.info("Listening to Frigate"), c.subscribe("frigate/events"))
    client.on_message = on_message
    client.connect_async(config.mqtt_host, config.mqtt_port)
    client.loop_start()
    threading.Thread(target=listen, daemon=True).start()

    next_tick = 0.0
    while True:
        try:
            work.get(timeout=5)()
        except queue.Empty:
            pass
        except Exception:
            log.exception("One message could not be handled")
        if time.time() >= next_tick:
            next_tick = time.time() + 5
            try:
                guard.tick(time.time())
            except Exception:
                log.exception("Checking the visits failed")


if __name__ == "__main__":
    main()
