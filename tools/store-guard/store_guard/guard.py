"""The rules and the messages. Time and Telegram are passed in, so every step can be tested."""

import logging
from datetime import datetime, timedelta
from pathlib import Path

from . import sales as pos
from .config import Config
from .store import ANSWERS, Store
from .visits import NO_KIOSK, Visits, match_sales, rule_of, shopped

log = logging.getLogger("store-guard")
RULES = {NO_KIOSK: "nobody stood at the kiosk", "no_sale": "stood at the kiosk, no sale found"}
DAY = 86_400
MOST = 10  # visits sent one by one in an evening; the rest come as one message


def count(n: int, one: str) -> str:
    return f"{n} {one}" if n == 1 else f"{n} {one}s"


class Guard:
    def __init__(self, config: Config, store: Store, telegram):
        self.config, self.store, self.telegram = config, store, telegram
        self.visits = Visits(config)

    # -- what comes in --

    def on_event(self, message: dict) -> None:
        self.visits.on_event(message)

    def tick(self, now: float) -> None:
        """Called every few seconds."""
        for v in self.visits.finished(now):
            id = self.store.add_visit(v, rule_of(v), shopped(v, self.config))
            # Only when the coming in was seen too: after a restart it was not, and nor was the kiosk.
            if self._alerts(now) and v.arrived is not None and shopped(v, self.config) and not v.at_kiosk:
                self._send_visit(id, "Someone left without standing at the kiosk.")
        self.read_sales()
        self._match(now)
        self._evening(now)

    def read_sales(self) -> None:
        folder = Path(self.config.sales_dir)
        for file in sorted(folder.glob("*.csv")) if folder.is_dir() else []:
            stat = file.stat()
            stamp = f"{stat.st_size}:{stat.st_mtime_ns}"
            if not self.store.new_file(file.name, stamp):
                continue
            try:
                self.store.add_sales(pos.read(file.read_bytes(), self.config))
            except ValueError as e:
                self.telegram.send(f"I could not read the sales file {file.name}. {e}.")
            self.store.read_file(file.name, stamp)

    def _match(self, now: float) -> None:
        since = now - 2 * DAY
        visits = self.store.visits(since, now + 1)
        paid = match_sales(visits, self.store.sale_times(since - DAY, now + DAY), self.config)
        for v in visits:
            if v["id"] in paid and v["paid_at"] is None:
                self.store.set(v["id"], paid_at=paid[v["id"]])
                if v["message"] and v["answer"] in (None, "later"):
                    self.telegram.edit(v["message"], f"{self._line(v)}\nPaid after all: a sale was found.")
            elif v["id"] not in paid and v["paid_at"] is not None:
                self.store.set(v["id"], paid_at=None)

    # -- what goes out --

    def _alerts(self, now: float) -> bool:
        return self.config.live_alerts and now >= float(self.store.note("paused_until") or 0)

    def _clock(self, t: float) -> str:
        return datetime.fromtimestamp(t, self.config.timezone).strftime("%H:%M")

    def _line(self, v: dict) -> str:
        stay = "" if v["arrived"] is None else f", {max(1, round((v['left_at'] - v['arrived']) / 60))} min inside"
        people = f", {v['people']} people" if v["people"] > 1 else ""
        crowd = " Others were inside, so this may be mixed up." if v["crowded"] else ""
        return f"Left at {self._clock(v['left_at'])}{stay}{people}: {RULES[v['rule']]}.{crowd}"

    def _send_visit(self, id: int, title: str) -> None:
        v = dict(self.store.visit(id))
        clip = f"\n{self.config.frigate_url.rstrip('/')}/api/events/{v['event']}/clip.mp4" if self.config.frigate_url else ""
        buttons = [(label, f"{key}:{id}") for key, label in ANSWERS.items()]
        message = self.telegram.send(f"{title}\n{self._line(v)}{clip}\nPlease watch the clip before you decide.", buttons)
        if message:
            self.store.set(id, message=message)

    def _evening(self, now: float) -> None:
        local = datetime.fromtimestamp(now, self.config.timezone)
        due = datetime.combine(local.date(), self.config.report_at, self.config.timezone)
        if local < due:
            due -= timedelta(days=1)
        last = float(self.store.note("reported") or 0)
        if not last:  # first start: begin counting now, do not report an evening it did not see
            self.store.note("reported", str(now))
        elif last < due.timestamp():
            if not self.report(last, now):
                return
            self.store.note("reported", str(now))
            self.store.forget_before(now - self.config.keep_days * DAY)

    def report(self, since: float, now: float) -> bool:
        """The review list. False when Telegram did not take it, so it is tried again."""
        visits = [v for v in self.store.visits(since, now) if v["shopped"]]
        last_sale = self.store.last_sale()
        head = f"Since {datetime.fromtimestamp(since, self.config.timezone):%d %b %H:%M}: {count(len(visits), 'visit')}, "
        if last_sale is None or last_sale < since:
            # Without sales every visit would look unpaid. Say so, and point at nobody.
            return bool(self.telegram.send(head + "but no new sales file came in, so I could not compare them."))
        # A visit newer than the last sale in the file waits for the next list, up to a week.
        waiting = [v for v in self.store.visits(now - 7 * DAY, now) if v["shopped"] and not v["listed"]]
        known = [v for v in waiting if v["left_at"] + self.config.sale_after_seconds <= last_sale]
        open_ = [v for v in known if v["paid_at"] is None and not v["message"]]
        open_.sort(key=lambda v: (v["crowded"], v["left_at"]))  # the clearest first
        late = len(waiting) - len(known)
        sent = self.telegram.send(
            f"{head}{count(len(self.store.sale_times(since, now)), 'sale')}, {count(len(open_), 'visit')} with no sale found."
            + (f" Newer than the last sale in the file: {count(late, 'visit')}. I check those next time." if late else "")
            + self._how_often_right(now)
        )
        if not sent:
            return False
        for v in open_[:MOST]:
            self._send_visit(v["id"], "No sale found for this visit.")
        if open_[MOST:]:
            self.telegram.send("The others:\n" + "\n".join(self._line(v) for v in open_[MOST : MOST + 30]))
        for v in known:
            self.store.set(v["id"], listed=1)
        return True

    def _how_often_right(self, now: float) -> str:
        done = [v for v in self.store.visits(now - 30 * DAY, now) if v["answer"] in ("paid", "false", "missed", "theft")]
        lines = []
        for rule, words in RULES.items():
            mine = [v for v in done if v["rule"] == rule]
            if mine:
                wrong = sum(v["answer"] in ("paid", "false") for v in mine)
                lines.append(f"\nLast 30 days, {words}: {wrong} of {len(mine)} were false alarms.")
        return "".join(lines)

    # -- what the admin answers --

    def on_answer(self, data: str, now: float) -> str:
        key, _, id = data.partition(":")
        visit = self.store.visit(int(id)) if id.isdigit() else None
        if key not in ANSWERS or visit is None:
            return "This visit is no longer kept."
        self.store.set(int(id), answer=key, answered_at=now)
        if visit["message"]:
            buttons = [(label, f"{k}:{id}") for k, label in ANSWERS.items()] if key == "later" else None
            self.telegram.edit(visit["message"], f"{self._line(dict(visit))}\nYour answer: {ANSWERS[key]}", buttons)
        return ANSWERS[key]

    def on_text(self, text: str, now: float) -> str:
        word, _, rest = text.strip().partition(" ")
        if word == "/pause":
            minutes = min(int(rest), 24 * 60) if rest.strip().isdigit() else 60
            self.store.note("paused_until", str(now + minutes * 60))
            return f"Live alerts are paused until {self._clock(now + minutes * 60)}. The evening list still comes."
        if word == "/resume":
            self.store.note("paused_until", "0")
            return "Live alerts are on." if self.config.live_alerts else "Live alerts are off in the settings. The evening list comes as usual."
        if word == "/list":
            self.report(now - DAY, now)
            return ""
        return "I know: /list (the last 24 hours), /pause 60 (minutes, while staff are in the shop), /resume."
