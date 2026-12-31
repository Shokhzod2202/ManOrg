import json
import tempfile
import unittest
from datetime import datetime
from pathlib import Path

from store_guard.config import Config, from_env
from store_guard.guard import DAY, Guard
from store_guard.sales import read
from store_guard.store import Store
from store_guard.telegram import Telegram
from store_guard.visits import match_sales

SEOUL = Config().timezone
NOON = datetime(2026, 12, 30, 12, 0, tzinfo=SEOUL).timestamp()


class Phone:
    def __init__(self):
        self.sent, self.edits, self.works = [], [], True

    def send(self, text, buttons=None):
        if not self.works:
            return None
        self.sent.append((text, buttons))
        return len(self.sent)

    def edit(self, message, text, buttons=None):
        self.edits.append((message, text))


class Shop:
    """A pretend shop: moves people about and lets the clock run."""

    def __init__(self, folder, **settings):
        self.sales = Path(folder) / "sales"
        self.sales.mkdir(exist_ok=True)
        self.config = Config(sales_dir=str(self.sales), frigate_url="http://frigate.test/", **settings)
        self.store = Store(f"{folder}/data/guard.db")
        self.phone = Phone()
        self.guard = Guard(self.config, self.store, self.phone)
        self.n = 0

    def walk(self, camera, at, *steps, label="person"):
        """One person on one camera; each step is (seconds after, zones)."""
        self.n += 1
        base = {"id": f"e{self.n}", "camera": camera, "label": label, "start_time": at, "false_positive": False}
        for i, (after, zones) in enumerate(steps):
            now = {**base, "frame_time": at + after, "current_zones": zones, "end_time": None}
            self.guard.on_event({"type": "update" if i else "new", "before": {}, "after": now})
        end = at + steps[-1][0] + 1
        # Frigate's last message may still name the last zone.
        self.guard.on_event({"type": "end", "before": {}, "after": {**now, "frame_time": end, "end_time": end}})

    def comes(self, at):
        self.walk("door", at, (0, ["door_out"]), (2, ["door_inside"]))

    def goes(self, at):
        self.walk("door", at, (0, ["door_inside"]), (2, ["door_out"]))
        self.guard.tick(at + 30)

    def pays_at_kiosk(self, at, seconds=40):
        self.walk("kiosk", at, (0, []), (1, ["kiosk_area"]), (1 + seconds, []))

    def sale_file(self, *times, name="sales.csv"):
        rows = [f"{datetime.fromtimestamp(t, SEOUL):%Y-%m-%d %H:%M:%S},12000" for t in times]
        (self.sales / name).write_text("일시,합계\n" + "\n".join(rows), encoding="utf-8")


class StoreGuardTest(unittest.TestCase):
    def setUp(self):
        self.folder = tempfile.TemporaryDirectory()
        self.addCleanup(self.folder.cleanup)

    def shop(self, **settings):
        shop = Shop(self.folder.name, **settings)
        self.addCleanup(shop.store.db.close)
        shop.guard.tick(NOON - 60)
        return shop

    def visits(self, shop):
        return shop.store.visits(0, NOON + 30 * DAY)

    def test_live_alerts_are_off_until_the_owner_turns_them_on(self):
        shop = self.shop()
        shop.comes(NOON)
        shop.goes(NOON + 300)
        self.assertEqual(len(self.visits(shop)), 1)
        self.assertEqual(shop.phone.sent, [])

    def test_live_note_only_when_nobody_stood_at_the_kiosk(self):
        shop = self.shop(live_alerts=True)
        shop.comes(NOON)
        shop.pays_at_kiosk(NOON + 100)
        shop.goes(NOON + 200)
        self.assertEqual(shop.phone.sent, [])
        shop.comes(NOON + 1000)
        shop.goes(NOON + 1300)
        [(text, buttons)] = shop.phone.sent
        self.assertIn("Left at 12:21, 5 min inside", text)
        self.assertIn("http://frigate.test/api/events/", text)
        self.assertIn("Please watch the clip before you decide", text)
        self.assertEqual([b[0] for b in buttons], ["Paid", "Missed sale", "False alarm", "Theft", "Look later"])

    def test_no_note_for_a_look_inside_a_passer_by_a_dog_or_an_arrival_it_missed(self):
        shop = self.shop(live_alerts=True)
        shop.comes(NOON)
        shop.goes(NOON + 15)
        shop.walk("door", NOON + 60, (0, ["door_out"]), (3, []))
        shop.walk("door", NOON + 70, (0, ["door_inside"]), (2, ["door_out"]), label="dog")
        shop.guard.tick(NOON + 120)
        shop.goes(NOON + 900)
        self.assertEqual(shop.phone.sent, [])
        self.assertEqual([v["shopped"] for v in self.visits(shop)], [0, 1])

    def test_passing_the_kiosk_quickly_is_not_paying(self):
        shop = self.shop(live_alerts=True)
        shop.comes(NOON)
        shop.pays_at_kiosk(NOON + 100, seconds=4)
        shop.goes(NOON + 200)
        self.assertEqual(len(shop.phone.sent), 1)

    def test_friends_who_leave_together_are_one_visit(self):
        shop = self.shop(live_alerts=True)
        shop.comes(NOON)
        shop.comes(NOON + 3)
        shop.pays_at_kiosk(NOON + 100)
        shop.walk("door", NOON + 200, (0, ["door_inside"]), (2, ["door_out"]))
        shop.goes(NOON + 206)
        self.assertEqual([(v["people"], v["rule"], v["crowded"]) for v in self.visits(shop)], [(2, "no_sale", 0)])
        self.assertEqual(shop.phone.sent, [])

    def test_it_says_when_others_were_inside(self):
        shop = self.shop()
        shop.comes(NOON)
        shop.comes(NOON + 100)
        shop.goes(NOON + 400)
        shop.goes(NOON + 600)
        self.assertEqual([v["crowded"] for v in self.visits(shop)], [1, 1])

    def test_pause_while_staff_are_in_the_shop(self):
        shop = self.shop(live_alerts=True)
        self.assertIn("paused until 13:00", shop.guard.on_text("/pause 60", NOON))
        shop.comes(NOON + 60)
        shop.goes(NOON + 300)
        self.assertEqual(shop.phone.sent, [])
        shop.guard.on_text("/resume", NOON + 400)
        shop.comes(NOON + 500)
        shop.goes(NOON + 800)
        self.assertEqual(len(shop.phone.sent), 1)

    def test_a_sale_that_arrives_later_clears_the_note(self):
        shop = self.shop(live_alerts=True)
        shop.comes(NOON)
        shop.goes(NOON + 300)
        shop.sale_file(NOON + 250)
        shop.guard.tick(NOON + 3600)
        self.assertEqual(shop.phone.edits[0][0], 1)
        self.assertIn("Paid after all", shop.phone.edits[0][1])

    def test_the_evening_list_shows_only_visits_with_no_sale(self):
        shop = self.shop()
        for start in (0, 1000, 2000):
            shop.comes(NOON + start)
            shop.pays_at_kiosk(NOON + start + 100)
            shop.goes(NOON + start + 200)
        shop.sale_file(NOON + 150, NOON + 2150, NOON + 9000)
        shop.guard.tick(NOON + 9 * 3600)
        self.assertEqual(shop.phone.sent, [])  # 21:00, not yet
        shop.guard.tick(NOON + 9.6 * 3600)
        self.assertIn("3 visits, 3 sales, 1 visit with no sale found", shop.phone.sent[0][0])
        self.assertEqual(len(shop.phone.sent), 2)
        self.assertIn("Left at 12:20", shop.phone.sent[1][0])
        shop.guard.tick(NOON + 9.7 * 3600)
        self.assertEqual(len(shop.phone.sent), 2)

    def test_without_a_sales_file_it_points_at_nobody(self):
        shop = self.shop()
        shop.comes(NOON)
        shop.goes(NOON + 300)
        shop.guard.tick(NOON + 10 * 3600)
        [(text, buttons)] = shop.phone.sent
        self.assertIn("no new sales file came in", text)
        self.assertIsNone(buttons)

    def test_a_visit_newer_than_the_last_sale_is_checked_the_next_evening(self):
        shop = self.shop()
        shop.comes(NOON)
        shop.goes(NOON + 300)
        shop.sale_file(NOON - 30)
        shop.guard.tick(NOON + 10 * 3600)
        self.assertIn("Newer than the last sale in the file: 1 visit.", shop.phone.sent[0][0])
        shop.sale_file(NOON + DAY, name="next-day.csv")
        before = len(shop.phone.sent)
        shop.guard.tick(NOON + 34 * 3600)
        self.assertIn("1 visit with no sale found", shop.phone.sent[before][0])
        self.assertIn("No sale found for this visit", shop.phone.sent[before + 1][0])

    def test_the_list_waits_when_telegram_is_down(self):
        shop = self.shop()
        shop.phone.works = False
        shop.guard.tick(NOON + 10 * 3600)
        shop.phone.works = True
        shop.guard.tick(NOON + 10 * 3600 + 5)
        self.assertEqual(len(shop.phone.sent), 1)

    def test_a_busy_evening_is_ten_notes_and_one_list(self):
        shop = self.shop()
        for i in range(14):
            shop.comes(NOON + i * 600)
            shop.goes(NOON + i * 600 + 300)
        shop.sale_file(NOON + 9 * 3600)
        shop.guard.tick(NOON + 10 * 3600)
        self.assertEqual(len(shop.phone.sent), 12)
        self.assertEqual(shop.phone.sent[-1][0].count("Left at"), 4)

    def test_answers_are_kept_and_show_how_often_it_was_wrong(self):
        shop = self.shop(live_alerts=True)
        for start, answer in ((0, "false"), (1000, "theft")):
            shop.comes(NOON + start)
            shop.goes(NOON + start + 300)
            shop.guard.on_answer(f"{answer}:{len(self.visits(shop))}", NOON + start + 400)
        self.assertIn("Your answer: False alarm", shop.phone.edits[0][1])
        shop.sale_file(NOON + 5000)
        shop.guard.read_sales()
        shop.guard.report(NOON - 60, NOON + 6000)
        self.assertIn("nobody stood at the kiosk: 1 of 2 were false alarms", shop.phone.sent[-1][0])
        self.assertEqual(shop.guard.on_answer("theft:999", NOON), "This visit is no longer kept.")
        self.assertEqual(shop.guard.on_answer("x' OR 1:1", NOON), "This visit is no longer kept.")

    def test_everything_is_forgotten_after_the_keeping_time(self):
        shop = self.shop(keep_days=5)
        shop.comes(NOON)
        shop.goes(NOON + 300)
        shop.sale_file(NOON + 250)
        shop.guard.tick(NOON + 300)
        shop.guard.tick(NOON + 6 * DAY)
        self.assertEqual(self.visits(shop), [])
        self.assertIsNone(shop.store.last_sale())

    def test_one_sale_pays_for_one_visit(self):
        visits = [{"id": 1, "arrived": 0, "left_at": 100}, {"id": 2, "arrived": 50, "left_at": 160}]
        self.assertEqual(match_sales(visits, [90], Config()), {1: 90})
        self.assertEqual(match_sales(visits, [90, 95], Config()), {1: 90, 2: 95})


class SalesFileTest(unittest.TestCase):
    def test_korean_files_cancelled_lines_and_overlaps(self):
        text = '판매일시,상품,결제금액\n2026.12.30 12:00:05,빵,"12,000"\n2026-12-30 12:05,우유,취소\n2026-12-30 12:06,환불,-5000\nbad,x,1\n'
        for encoding in ("cp949", "utf-8-sig"):
            self.assertEqual(read(text.encode(encoding), Config()), [(NOON + 5, 12000)])
        with self.assertRaises(ValueError):
            read(b"a,b\n1,2", Config())
        with tempfile.TemporaryDirectory() as d:
            store = Store(f"{d}/x.db")
            store.add_sales([(1.0, 5), (1.0, 5)])
            store.add_sales([(1.0, 5), (1.0, 5), (2.0, 5)])
            self.assertEqual(len(store.sale_times(0, 9)), 3)
            store.db.close()


class SettingsAndTelegramTest(unittest.TestCase):
    def test_settings_come_from_the_environment_and_secrets_are_not_printed(self):
        c = from_env({"STORE_GUARD_LIVE_ALERTS": "yes", "STORE_GUARD_REPORT_AT": "22:00", "STORE_GUARD_KIOSK_SECONDS": "15", "STORE_GUARD_TELEGRAM_TOKEN": "s3cret"})
        self.assertEqual((c.live_alerts, c.report_at.hour, c.kiosk_seconds), (True, 22, 15.0))
        self.assertNotIn("s3cret", repr(c))
        self.assertFalse(from_env({}).live_alerts)

    def test_only_the_admins_chat_is_listened_to(self):
        t = Telegram("token", "42")
        calls = []
        updates = [
            {"update_id": 1, "message": {"chat": {"id": 7}, "text": "/list"}},
            {"update_id": 2, "message": {"chat": {"id": 42}, "text": "/list"}},
            {"update_id": 3, "callback_query": {"id": "q", "data": "theft:1", "message": {"chat": {"id": 7}}}},
            {"update_id": 4, "callback_query": {"id": "q", "data": "paid:1", "message": {"chat": {"id": 42}}}},
        ]
        t._call = lambda method, **body: calls.append((method, json.dumps(body))) or (updates if method == "getUpdates" else None)
        heard = []
        t.listen(lambda d: heard.append(d) or "ok", lambda x: heard.append(x) or "")
        self.assertEqual(heard, ["/list", "paid:1"])


if __name__ == "__main__":
    unittest.main()
