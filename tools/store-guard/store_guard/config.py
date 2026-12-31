"""Settings, all from the environment, so nothing about a real store is in the repository."""

import os
from dataclasses import dataclass
from datetime import time
from zoneinfo import ZoneInfo


@dataclass(frozen=True)
class Config:
    # Frigate camera and zone names, as drawn in Frigate. Never a camera brand or address.
    door_camera: str = "door"
    door_inside: str = "door_inside"
    door_out: str = "door_out"
    kiosk_camera: str = "kiosk"
    kiosk_area: str = "kiosk_area"
    # The plan's starting numbers (docs/unmanned-store-security-plan.md, open question 7).
    kiosk_seconds: float = 10
    shopping_seconds: float = 30
    group_seconds: float = 20
    # A sale belongs to a visit from its start until this long after the person left.
    sale_after_seconds: float = 120
    keep_days: int = 30
    # Off until the owner has read the evening lists for a while (plan, phase 1 before phase 2).
    live_alerts: bool = False
    report_at: time = time(21, 30)
    timezone: ZoneInfo = ZoneInfo("Asia/Seoul")
    data_dir: str = "/data"
    sales_dir: str = "/sales"
    mqtt_host: str = "mosquitto"
    mqtt_port: int = 1883
    mqtt_user: str = ""
    mqtt_password: str = ""
    # Where the admin's phone opens Frigate (over Tailscale), for the clip links.
    frigate_url: str = ""
    telegram_token: str = ""
    telegram_chat: str = ""

    def __repr__(self) -> str:  # never print the token or a password, not even in a traceback
        return f"Config(live_alerts={self.live_alerts}, report_at={self.report_at})"


def from_env(env=os.environ) -> Config:
    got = {}
    for name, field in Config.__dataclass_fields__.items():
        raw = env.get(f"STORE_GUARD_{name.upper()}", "").strip()
        if not raw:
            continue
        default = field.default
        if isinstance(default, bool):
            got[name] = raw.lower() in ("1", "true", "yes", "on")
        elif isinstance(default, time):
            got[name] = time.fromisoformat(raw)
        elif isinstance(default, ZoneInfo):
            got[name] = ZoneInfo(raw)
        else:
            got[name] = type(default)(raw)
    return Config(**got)
