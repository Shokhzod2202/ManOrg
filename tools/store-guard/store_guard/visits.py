"""Turns Frigate's person events into visits, and matches visits with sales.

A camera does not know who a person is, and this code never tries to find out. A visit is only
"somebody came in, somebody went out", paired in order. With several people inside the pairing is a
guess, so everything here is a question for a person and never a verdict.
"""

from dataclasses import dataclass, field

from .config import Config

NO_KIOSK = "no_kiosk"  # left without anyone standing at the kiosk
NO_SALE = "no_sale"  # stood at the kiosk, but no sale was found for the time


@dataclass
class Visit:
    left: float
    arrived: float | None
    people: int = 1
    event: str = ""  # Frigate's id of the person leaving, for the clip
    at_kiosk: bool = False
    # Another visit was going on at the same time, so the pairing may be wrong.
    crowded: bool = False


@dataclass
class _Track:
    """One person on one camera, for as long as Frigate follows them."""

    first: set
    last: set
    seen: set
    start: float
    kiosk_since: float | None = None


@dataclass
class Visits:
    config: Config
    tracks: dict = field(default_factory=dict)
    arrivals: list = field(default_factory=list)
    kiosk_stays: list = field(default_factory=list)  # (from, to), each used by one visit
    leaving: Visit | None = None  # still open for the rest of a group
    last_left: float = 0

    def on_event(self, message: dict) -> None:
        """One message from Frigate's `frigate/events` topic."""
        after = message.get("after") or {}
        if after.get("label") != "person" or after.get("false_positive"):
            return
        camera, key = after.get("camera"), after.get("id")
        if camera not in (self.config.door_camera, self.config.kiosk_camera) or not key:
            return
        ended = message.get("type") == "end"
        now = float((ended and after.get("end_time")) or after.get("frame_time") or after["start_time"])
        zones = set() if ended else set(after.get("current_zones") or [])
        track = self.tracks.get(key)
        if track is None:
            track = self.tracks[key] = _Track(set(), set(), set(), float(after.get("start_time") or now))
        if zones:
            track.first = track.first or zones
            track.last = zones
            track.seen |= zones
        if camera == self.config.kiosk_camera:
            self._kiosk(track, zones, now)
        if ended:
            del self.tracks[key]
            if camera == self.config.door_camera:
                self._door(track, key, now)

    def _kiosk(self, track: _Track, zones: set, now: float) -> None:
        if self.config.kiosk_area in zones:
            if track.kiosk_since is None:
                track.kiosk_since = now
        elif track.kiosk_since is not None:
            if now - track.kiosk_since >= self.config.kiosk_seconds:
                self.kiosk_stays.append((track.kiosk_since, now))
            track.kiosk_since = None

    def _door(self, track: _Track, key: str, now: float) -> None:
        inside, out = self.config.door_inside, self.config.door_out
        if not {inside, out} <= track.seen:
            return  # walked past, or stayed on one side of the door
        if out in track.last and out not in track.first:
            self._left(key, now)
        elif inside in track.last and inside not in track.first:
            self.arrivals.append(track.start)

    def _left(self, key: str, now: float) -> None:
        arrived = self.arrivals.pop(0) if self.arrivals else None
        if self.leaving and now - self.leaving.left <= self.config.group_seconds:
            # Friends leaving together paid together: one visit, one possible note.
            self.leaving.people += 1
            self.leaving.left = now
            return
        self.leaving = Visit(left=now, arrived=arrived, event=key)

    def finished(self, now: float) -> list[Visit]:
        """The visit whose group has all left by `now`, with whether anyone stood at the kiosk."""
        v = self.leaving
        if v is None or now - v.left <= self.config.group_seconds:
            return []
        self.leaving = None
        start = v.arrived if v.arrived is not None else v.left - 3600
        for stay in self.kiosk_stays:
            if start <= stay[0] and stay[1] <= v.left + 10:
                v.at_kiosk = True
                self.kiosk_stays.remove(stay)
                break
        others_before = v.arrived is not None and self.last_left > v.arrived
        v.crowded = others_before or any(a <= v.left for a in self.arrivals)
        self.last_left = v.left
        # Nobody shops for six hours: an arrival that old was somebody whose leaving was missed.
        self.arrivals = [a for a in self.arrivals if now - a < 6 * 3600]
        self.kiosk_stays = [s for s in self.kiosk_stays if now - s[1] < 6 * 3600]
        self.tracks = {k: t for k, t in self.tracks.items() if now - t.start < 6 * 3600}
        return [v]


def shopped(visit: Visit, config: Config) -> bool:
    """Long enough inside to have shopped. An unknown arrival counts, so the evening list has it."""
    return visit.arrived is None or visit.left - visit.arrived >= config.shopping_seconds


def rule_of(visit: Visit) -> str:
    return NO_SALE if visit.at_kiosk else NO_KIOSK


def match_sales(visits: list[dict], sales: list[float], config: Config) -> dict[int, float]:
    """Visit id to sale time. Each sale pays for one visit; the visit that ended soonest after goes first."""
    paid: dict[int, float] = {}
    for sale in sorted(sales):
        best = None
        for v in visits:
            if v["id"] in paid:
                continue
            start = v["arrived"] if v["arrived"] is not None else v["left_at"] - 3600
            if start <= sale <= v["left_at"] + config.sale_after_seconds:
                gap = abs(v["left_at"] - sale)
                if best is None or gap < best[0]:
                    best = (gap, v["id"])
        if best:
            paid[best[1]] = sale
    return paid
