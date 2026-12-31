"""Reads the POS sales files the owner already downloads. Only the time and the total are kept."""

import csv
import io
import re
from datetime import datetime

from .config import Config

TIMES = ("time", "sold at", "date", "datetime", "일시", "판매일시", "결제일시", "거래일시", "승인일시")
TOTALS = ("total", "amount", "합계", "총액", "결제금액", "판매금액", "금액")
CANCELLED = ("취소", "환불", "cancel", "refund")


def _pick(names: list[str], wanted: tuple[str, ...]) -> int | None:
    clean = [n.strip().lower() for n in names]
    return next((clean.index(w) for w in wanted if w in clean), None)


def _time(text: str, config: Config) -> float | None:
    text = re.sub(r"[./]", "-", text.strip()).replace("T", " ")
    for shape in ("%Y-%m-%d %H:%M:%S", "%Y-%m-%d %H:%M"):
        try:
            return datetime.strptime(text, shape).replace(tzinfo=config.timezone).timestamp()
        except ValueError:
            continue
    return None


def read(data: bytes, config: Config) -> list[tuple[float, int]]:
    """(time, total) for each sale. A cancelled line, or one it cannot read, is left out."""
    for encoding in ("utf-8-sig", "cp949"):
        try:
            text = data.decode(encoding)
            break
        except UnicodeDecodeError:
            continue
    else:
        return []
    rows = list(csv.reader(io.StringIO(text), delimiter="\t" if "\t" in text.split("\n", 1)[0] else ","))
    if not rows:
        return []
    when, total = _pick(rows[0], TIMES), _pick(rows[0], TOTALS)
    if when is None or total is None:
        raise ValueError("The first line needs a time column and a total column")
    out = []
    for row in rows[1:]:
        if len(row) <= max(when, total) or any(c in cell.lower() for cell in row for c in CANCELLED):
            continue
        at = _time(row[when], config)
        digits = re.sub(r"[^\d-]", "", row[total])
        if at is not None and re.fullmatch(r"\d+", digits) and int(digits) > 0:
            out.append((at, int(digits)))
    return out
