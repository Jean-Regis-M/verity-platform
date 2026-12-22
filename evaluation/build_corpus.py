"""Ingestion pipeline: build the seed reference corpus from openly licensed sources.

Usage:
    python evaluation/build_corpus.py                 # Wikipedia + arXiv metadata
    python evaluation/build_corpus.py --folder DIR    # add your own .txt/.md files (you hold the rights)

Every record keeps its provenance (URL, licence, retrieval date).
"""

from __future__ import annotations

import argparse
import gzip
import json
import sys
import time
from datetime import UTC, datetime
from pathlib import Path

import httpx

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "data" / "corpus" / "seed.jsonl.gz"
AGENT = "verity-platform-corpus-builder/1.0 (+https://github.com/Jean-Regis-M/verity-platform)"
TODAY = datetime.now(UTC).date().isoformat()


def wikipedia(client: httpx.Client, titles: list[str]):
    for title in titles:
        for attempt in range(4):
            response = client.get("https://en.wikipedia.org/w/api.php", params={
                "action": "query", "prop": "extracts", "explaintext": 1, "titles": title,
                "format": "json", "redirects": 1})
            if response.status_code != 429:
                break
            time.sleep(5 * (attempt + 1))
        if response.status_code != 200:
            print(f"skip {title}: HTTP {response.status_code}", file=sys.stderr)
            continue
        for page in response.json()["query"]["pages"].values():
            if not page.get("extract"):
                print(f"skip {title}: no extract", file=sys.stderr)
                continue
            text = page["extract"].split("\n== See also ==")[0].split("\n== References ==")[0]
            yield {"key": f"wikipedia:{page['pageid']}", "title": page["title"], "text": text[:14_000],
                   "url": f"https://en.wikipedia.org/?curid={page['pageid']}", "author": "Wikipedia contributors",
                   "collection": "Wikipedia", "licence": "CC BY-SA 4.0", "retrieved_at": TODAY}
        time.sleep(1.0)


def folder(path: Path):
    for file in sorted(path.rglob("*")):
        if file.suffix.lower() in {".txt", ".md"} and file.is_file():
            yield {"key": f"file:{file.name}", "title": file.stem, "text": file.read_text(encoding="utf-8", errors="replace"),
                   "collection": "local folder", "licence": "supplied by operator", "retrieved_at": TODAY}


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--folder", type=Path)
    parser.add_argument("--out", type=Path, default=OUT)
    args = parser.parse_args()
    titles = json.loads((ROOT / "data" / "corpus" / "topics.json").read_text(encoding="utf-8"))
    seen: dict[str, dict] = {}
    with httpx.Client(timeout=30, headers={"User-Agent": AGENT}) as client:
        for record in wikipedia(client, titles):
            seen[record["key"]] = record
    if args.folder:
        for record in folder(args.folder):
            seen[record["key"]] = record
    args.out.parent.mkdir(parents=True, exist_ok=True)
    with gzip.open(args.out, "wt", encoding="utf-8") as handle:
        for record in seen.values():
            handle.write(json.dumps(record, ensure_ascii=False) + "\n")
    print(f"wrote {len(seen)} documents to {args.out}")


if __name__ == "__main__":
    main()
