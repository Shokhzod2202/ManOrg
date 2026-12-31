"""What is remembered: times, the rule, the admin's answer and the clip's id. No picture, no person."""

import sqlite3
from pathlib import Path

ANSWERS = {"paid": "Paid", "missed": "Missed sale", "false": "False alarm", "theft": "Theft", "later": "Look later"}


class Store:
    def __init__(self, path: str):
        Path(path).parent.mkdir(parents=True, exist_ok=True)
        self.db = sqlite3.connect(path)
        self.db.row_factory = sqlite3.Row
        self.db.executescript(
            """
            CREATE TABLE IF NOT EXISTS visits (
              id INTEGER PRIMARY KEY, arrived REAL, left_at REAL NOT NULL, people INTEGER NOT NULL,
              event TEXT NOT NULL, rule TEXT NOT NULL, shopped INTEGER NOT NULL, crowded INTEGER NOT NULL,
              paid_at REAL, listed INTEGER, message INTEGER, answer TEXT, answered_at REAL);
            CREATE TABLE IF NOT EXISTS sales (at REAL NOT NULL, total INTEGER NOT NULL, nth INTEGER NOT NULL,
              PRIMARY KEY (at, total, nth));
            CREATE TABLE IF NOT EXISTS files (name TEXT PRIMARY KEY, stamp TEXT NOT NULL);
            CREATE TABLE IF NOT EXISTS notes (key TEXT PRIMARY KEY, value TEXT NOT NULL);
            """
        )

    def add_visit(self, v, rule: str, shopped: bool) -> int:
        with self.db:
            return self.db.execute(
                "INSERT INTO visits (arrived, left_at, people, event, rule, shopped, crowded) VALUES (?,?,?,?,?,?,?)",
                (v.arrived, v.left, v.people, v.event, rule, shopped, v.crowded),
            ).lastrowid

    def add_sales(self, sales: list[tuple[float, int]]) -> None:
        """Reading the same file twice, or two files that overlap, adds nothing twice."""
        seen: dict = {}
        with self.db:
            for sale in sales:
                seen[sale] = seen.get(sale, 0) + 1
                self.db.execute("INSERT OR IGNORE INTO sales VALUES (?,?,?)", (*sale, seen[sale]))

    def visit(self, id: int):
        return self.db.execute("SELECT * FROM visits WHERE id = ?", (id,)).fetchone()

    def visits(self, since: float, until: float) -> list[dict]:
        q = "SELECT * FROM visits WHERE left_at >= ? AND left_at < ? ORDER BY left_at"
        return [dict(r) for r in self.db.execute(q, (since, until))]

    def sale_times(self, since: float, until: float) -> list[float]:
        q = "SELECT at FROM sales WHERE at >= ? AND at < ? ORDER BY at"
        return [r["at"] for r in self.db.execute(q, (since, until))]

    def last_sale(self) -> float | None:
        return self.db.execute("SELECT max(at) AS at FROM sales").fetchone()["at"]

    def set(self, id: int, **values) -> None:
        with self.db:
            for column, value in values.items():
                assert column in ("paid_at", "listed", "message", "answer", "answered_at")
                self.db.execute(f"UPDATE visits SET {column} = ? WHERE id = ?", (value, id))

    def note(self, key: str, value: str | None = None) -> str | None:
        if value is not None:
            with self.db:
                self.db.execute("INSERT OR REPLACE INTO notes VALUES (?,?)", (key, value))
            return value
        row = self.db.execute("SELECT value FROM notes WHERE key = ?", (key,)).fetchone()
        return row["value"] if row else None

    def new_file(self, name: str, stamp: str) -> bool:
        row = self.db.execute("SELECT stamp FROM files WHERE name = ?", (name,)).fetchone()
        return row is None or row["stamp"] != stamp

    def read_file(self, name: str, stamp: str) -> None:
        with self.db:
            self.db.execute("INSERT OR REPLACE INTO files VALUES (?,?)", (name, stamp))

    def forget_before(self, when: float) -> None:
        """Past the keeping time nothing about a visit or a sale stays here."""
        with self.db:
            self.db.execute("DELETE FROM visits WHERE left_at < ?", (when,))
            self.db.execute("DELETE FROM sales WHERE at < ?", (when,))
