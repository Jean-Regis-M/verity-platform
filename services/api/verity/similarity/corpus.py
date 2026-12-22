"""SQLite-backed reference corpus with provenance, fingerprints and BM25 (FTS5)."""

from __future__ import annotations

import gzip
import json
import sqlite3
import threading
from dataclasses import asdict, dataclass
from pathlib import Path

from ..text import tokens
from .fingerprint import winnow

MIGRATIONS = [
    """
    CREATE TABLE documents (
        id INTEGER PRIMARY KEY, key TEXT NOT NULL UNIQUE, title TEXT NOT NULL, url TEXT,
        author TEXT, published TEXT, collection TEXT NOT NULL, licence TEXT,
        retrieved_at TEXT NOT NULL, body TEXT NOT NULL
    );
    CREATE TABLE fingerprints (hash INTEGER NOT NULL, doc_id INTEGER NOT NULL
        REFERENCES documents(id) ON DELETE CASCADE);
    CREATE INDEX fingerprints_hash ON fingerprints(hash);
    CREATE VIRTUAL TABLE documents_fts USING fts5(body, content='documents', content_rowid='id');
    """,
]


@dataclass
class Source:
    key: str
    title: str
    text: str
    url: str = ""
    author: str = ""
    published: str = ""
    collection: str = "user-supplied"
    licence: str = ""
    retrieved_at: str = ""

    def meta(self) -> dict:
        data = asdict(self)
        data.pop("text")
        return data


class Corpus:
    def __init__(self, path: str | Path = ":memory:") -> None:
        self._db = sqlite3.connect(str(path), check_same_thread=False)
        self._db.row_factory = sqlite3.Row
        self._db.execute("PRAGMA foreign_keys = ON")
        self._lock = threading.Lock()
        self._migrate()

    def _migrate(self) -> None:
        version = self._db.execute("PRAGMA user_version").fetchone()[0]
        for number, script in enumerate(MIGRATIONS[version:], start=version + 1):
            self._db.executescript(script)
            self._db.execute(f"PRAGMA user_version = {int(number)}")
        self._db.commit()

    def add(self, source: Source) -> bool:
        """Insert a document; returns False when the key is already indexed."""
        with self._lock, self._db:
            cursor = self._db.execute(
                "INSERT OR IGNORE INTO documents (key,title,url,author,published,collection,licence,retrieved_at,body)"
                " VALUES (?,?,?,?,?,?,?,?,?)",
                (source.key, source.title, source.url, source.author, source.published,
                 source.collection, source.licence, source.retrieved_at, source.text),
            )
            if not cursor.rowcount:
                return False
            doc_id = cursor.lastrowid
            grams = winnow([t.norm for t in tokens(source.text)])
            self._db.executemany("INSERT INTO fingerprints VALUES (?,?)", [(h, doc_id) for h in grams])
            self._db.execute("INSERT INTO documents_fts(rowid, body) VALUES (?,?)", (doc_id, source.text))
        return True

    def load_jsonl(self, path: str | Path) -> int:
        opener = gzip.open if str(path).endswith(".gz") else open
        with opener(path, "rt", encoding="utf-8") as handle:
            return sum(self.add(Source(**json.loads(line))) for line in handle if line.strip())

    def candidates(self, text: str, limit: int = 8) -> list[Source]:
        """Union of fingerprint-overlap and BM25 candidates."""
        toks = [t.norm for t in tokens(text)]
        grams = list(winnow(toks))[:900]
        ids: list[int] = []
        with self._lock:
            if grams:
                marks = ",".join("?" * len(grams))
                rows = self._db.execute(
                    f"SELECT doc_id, COUNT(*) AS n FROM fingerprints WHERE hash IN ({marks}) "  # noqa: S608
                    "GROUP BY doc_id ORDER BY n DESC LIMIT ?",
                    (*grams, limit),
                ).fetchall()
                ids = [r["doc_id"] for r in rows]
            # quoted terms keep FTS5 from reading user text as query syntax
            rare = sorted({t for t in toks if len(t) > 5 and t.isalnum()}, key=len, reverse=True)[:30]
            if rare:
                rows = self._db.execute(
                    "SELECT rowid FROM documents_fts WHERE documents_fts MATCH ? ORDER BY bm25(documents_fts) LIMIT ?",
                    (" OR ".join(f'"{t}"' for t in rare), limit),
                ).fetchall()
                ids += [r["rowid"] for r in rows if r["rowid"] not in ids]
            sources = []
            for doc_id in ids[: limit * 2]:
                row = self._db.execute("SELECT * FROM documents WHERE id = ?", (doc_id,)).fetchone()
                sources.append(Source(
                    key=row["key"], title=row["title"], text=row["body"], url=row["url"] or "",
                    author=row["author"] or "", published=row["published"] or "",
                    collection=row["collection"], licence=row["licence"] or "",
                    retrieved_at=row["retrieved_at"],
                ))
        return sources

    def stats(self) -> dict:
        with self._lock:
            rows = self._db.execute(
                "SELECT collection, COUNT(*) AS n, SUM(LENGTH(body)) AS chars FROM documents GROUP BY collection"
            ).fetchall()
        return {
            "documents": sum(r["n"] for r in rows),
            "collections": {r["collection"]: {"documents": r["n"], "characters": r["chars"]} for r in rows},
        }
