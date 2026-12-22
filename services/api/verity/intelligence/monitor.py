"""Scheduled monitoring and human review.

    python -m verity.intelligence.monitor run --cadence daily|weekly|monthly
    python -m verity.intelligence.monitor list
    python -m verity.intelligence.monitor approve <id> --by <name> [--note ...]
    python -m verity.intelligence.monitor reject  <id> --by <name> [--note ...]

A run only reads sources and queues review items. It never changes the registry's approved
values or any production model; `approve` is the only way in, and a person has to type it.
"""

from __future__ import annotations

import argparse
import hashlib
import json
import re
from collections.abc import Callable
from datetime import UTC, datetime
from pathlib import Path

from . import adapters, registry
from .sources import CADENCES, DAILY, DATASET_QUERIES, HF_ORGS, IN_USE, MONTHLY, PAGES, PAPER_QUERIES, WEEKLY, Page

STATE_PATH = registry.DATA / "state.json"
DEAD_LETTER_AFTER = 3
ROOT = Path(__file__).resolve().parents[4]


def now() -> str:
    return datetime.now(UTC).isoformat(timespec="seconds")


def empty_state() -> dict:
    return {"baseline": {}, "items": {}, "sources": {}, "runs": []}


def load_state(path: Path = STATE_PATH) -> dict:
    return json.loads(path.read_text(encoding="utf-8")) if path.exists() else empty_state()


class Run:
    def __init__(self, state: dict, entries: list[registry.Entry], fetcher: adapters.Fetcher) -> None:
        self.state, self.entries, self.fetcher = state, {e.key: e for e in entries}, fetcher
        self.new_items = self.failed = self.ok = self.skipped = 0

    def item(self, kind: str, title: str, url: str, value: str, detail: dict) -> None:
        """Queue a change once. The id depends on what changed, so re-running adds nothing."""
        key = hashlib.sha256(f"{kind}|{url}|{value}".encode()).hexdigest()[:12]
        if key not in self.state["items"]:
            self.state["items"][key] = {"id": key, "kind": kind, "title": title[:300], "url": url,
                                        "retrieved_at": now(), "status": "pending", "detail": detail}
            self.new_items += 1

    def job(self, name: str, work: Callable[[], None], retry_dead: bool) -> None:
        """Run one source in isolation: a failure is recorded and never stops the others."""
        health = self.state["sources"].setdefault(name, {"failures": 0, "last_success": "", "error": ""})
        if health["failures"] >= DEAD_LETTER_AFTER and not retry_dead:
            self.skipped += 1
            return
        health["last_attempt"] = now()
        try:
            work()
        except (adapters.SourceError, KeyError, TypeError, AttributeError) as error:
            health["failures"] += 1
            health["error"] = str(error)[:200] or type(error).__name__
            self.failed += 1
        else:
            health.update(failures=0, error="", last_success=now())
            self.ok += 1

    def seen(self, name: str, values: list[str]) -> list[str]:
        """Values not met before. The first reading of a source is its baseline, not news."""
        known = self.state["baseline"].get(name)
        fresh = [] if known is None else [v for v in values if v not in known]
        self.state["baseline"][name] = sorted(set(known or []) | set(values))
        return fresh

    # checks

    def repository(self, model_id: str) -> None:
        meta = adapters.hf_model(self.fetcher, model_id)
        entry = self.entries.get(f"hf:{model_id}")
        if entry is None:
            raise KeyError(f"{model_id} is not registered")
        for field in ("revision", "license"):
            before, after = getattr(entry, field), meta[field]
            if before and after and before != after:
                self.item("model-changed", f"{model_id}: {field} changed", meta["url"], f"{field}:{after}",
                          {"key": entry.key, "field": field, "before": before, "after": after,
                           "note": "A changed repository is not evidence that the model performs differently."})

    def page(self, page: Page) -> None:
        found = adapters.read_page(self.fetcher, page.url, page.term, page.pattern)
        if not found["term_found"]:
            raise adapters.SourceError(f"'{page.term}' was not found on the page")
        for identifier in self.seen(f"page:{page.key}", found["identifiers"]):
            self.item("identifier-observed", f"{page.provider}: '{identifier}' now appears in the documentation", page.url,
                      identifier, {"key": f"page:{page.key}", "identifier": identifier})

    def organisation(self, org: str, provider: str) -> None:
        for model_id in self.seen(f"org:{org}", adapters.hf_newest(self.fetcher, org)):
            meta = adapters.hf_model(self.fetcher, model_id)
            self.item("model-discovered", f"{provider}: new repository {model_id}", meta["url"], model_id,
                      {"provider": provider, "metadata": meta, "gates": registry.adoption_gates(meta)})

    def datasets(self, query: str) -> None:
        found = {d["id"]: d for d in adapters.hf_datasets(self.fetcher, query)}
        for key in self.seen(f"datasets:{query}", list(found)):
            self.item("dataset", f"Dataset: {key}", found[key]["url"], key, {"license": found[key]["license"]})

    def papers(self, query: str) -> None:
        found = {p["id"]: p for p in adapters.arxiv_recent(self.fetcher, query)}
        for key in self.seen(f"papers:{query}", list(found)):
            self.item("publication", found[key]["title"], found[key]["url"], key, {"published": found[key]["published"]})

    def advisories(self, ecosystem: str, name: str, version: str) -> None:
        # an advisory is news even on the first reading
        for a in adapters.osv_advisories(self.fetcher, ecosystem, name, version):
            self.item("security-advisory", f"{a['id']}: {name} {version}", a["url"], a["id"], a)


def dependencies(root: Path = ROOT) -> list[tuple[str, str, str]]:
    """Direct dependencies at the versions actually installed or pinned."""
    found: list[tuple[str, str, str]] = []
    requirements = root / "services" / "api" / "requirements.txt"
    if requirements.exists():
        from importlib import metadata

        for line in requirements.read_text(encoding="utf-8").splitlines():
            if match := re.match(r"^([A-Za-z0-9_.-]+)", line.strip()):
                try:
                    found.append(("PyPI", match[1], metadata.version(match[1])))
                except metadata.PackageNotFoundError:
                    continue
    lock = root / "apps" / "web" / "package-lock.json"
    if lock.exists():
        packages = json.loads(lock.read_text(encoding="utf-8")).get("packages", {})
        for name in packages.get("", {}).get("dependencies", {}):
            if version := packages.get(f"node_modules/{name}", {}).get("version"):
                found.append(("npm", name, version))
    return found


def run(cadence: str, state: dict, entries: list[registry.Entry], fetcher: adapters.Fetcher,
        *, retry_dead: bool = False, deps: list[tuple[str, str, str]] | None = None) -> dict:
    """Weekly includes the daily checks; monthly includes both."""
    r = Run(state, entries, fetcher)
    started = now()
    level = CADENCES.index(cadence)
    if level >= CADENCES.index(DAILY):
        for e in entries:
            if e.model_id and e.kind == "model" and e.status != "rejected":
                r.job(f"repository:{e.model_id}", lambda m=e.model_id: r.repository(m), retry_dead)
        for ecosystem, name, version in dependencies() if deps is None else deps:
            r.job(f"advisories:{name}", lambda a=(ecosystem, name, version): r.advisories(*a), retry_dead)
    if level >= CADENCES.index(WEEKLY):
        for page in PAGES:
            r.job(f"page:{page.key}", lambda p=page: r.page(p), retry_dead)
        for org, provider in HF_ORGS.items():
            r.job(f"org:{org}", lambda o=org, p=provider: r.organisation(o, p), retry_dead)
        for query in DATASET_QUERIES:
            r.job(f"datasets:{query}", lambda q=query: r.datasets(q), retry_dead)
        for query in PAPER_QUERIES:
            r.job(f"papers:{query}", lambda q=query: r.papers(q), retry_dead)
    summary = {"cadence": cadence, "started": started, "finished": now(), "succeeded": r.ok, "failed": r.failed,
               "skipped_dead_letter": r.skipped, "new_items": r.new_items}
    state["runs"] = [*state["runs"], summary][-60:]
    return summary


def decide(state: dict, entries: list[registry.Entry], item_id: str, approve: bool, by: str, note: str = "") -> list[registry.Entry]:
    item = state["items"].get(item_id)
    if item is None:
        raise KeyError(f"no item {item_id}")
    if item["status"] != "pending":
        raise ValueError(f"item {item_id} is already {item['status']}")
    if not by.strip():
        raise ValueError("a reviewer name is required")
    by_key = {e.key: e for e in entries}
    evidence = registry.Evidence(url=item["url"], retrieved_at=item["retrieved_at"], note=f"reviewed by {by}")
    detail = item["detail"]
    if approve and item["kind"] == "model-changed":
        entry = by_key[detail["key"]]
        setattr(entry, detail["field"], detail["after"])
        entry.evidence.append(evidence)
        entry.last_verified = item["retrieved_at"][:10]
    elif approve and item["kind"] == "identifier-observed":
        entry = by_key[detail["key"]]
        entry.identifiers_observed = sorted({*entry.identifiers_observed, detail["identifier"]})
        entry.evidence.append(evidence)
    elif approve and item["kind"] == "model-discovered":
        meta = detail["metadata"]
        by_key[f"hf:{meta['model_id']}"] = entry_from_hf(meta, detail["provider"], item["retrieved_at"][:10])
    item.update(status="approved" if approve else "rejected", decided_by=by[:80], decided_at=now(), note=note[:500])
    return list(by_key.values())


def entry_from_hf(meta: dict, provider: str, day: str, *, in_use: bool = False, revision: str = "") -> registry.Entry:
    gates = registry.adoption_gates(meta)
    return registry.Entry(
        key=f"hf:{meta['model_id']}", kind="model", provider=provider, family=meta["model_id"].split("/")[-1],
        model_id=meta["model_id"], public_name=meta["model_id"].split("/")[-1],
        repository_created=meta["repository_created"], architectures=meta["architectures"],
        modalities=[meta["pipeline"]] if meta["pipeline"] else [], model_card_url=meta["url"], license=meta["license"],
        inference_methods=[meta["library"]] if meta["library"] else [],
        limitations=[f"{g['gate']}: {g['detail']}" for g in gates if g["result"] == "fail"],
        category="verified", status="in-use" if in_use else "registered", revision=revision or meta["revision"],
        evidence=[registry.Evidence(url=meta["url"], retrieved_at=day, note="Hugging Face Hub metadata")],
        last_verified=day,
    )


def seed(fetcher: adapters.Fetcher) -> tuple[list[registry.Entry], list[str]]:
    """Build the registry from the live sources. Unreachable sources are recorded as unknown."""
    day, entries, problems = now()[:10], [], []
    for page in PAGES:
        entry = registry.Entry(key=f"page:{page.key}", kind=page.kind, provider=page.provider, family=page.family,
                               public_name=page.family, documentation_url=page.url, category="unknown")
        try:
            found = adapters.read_page(fetcher, page.url, page.term, page.pattern)
            if not found["term_found"]:
                raise adapters.SourceError(f"'{page.term}' was not found on the page")
        except adapters.SourceError as error:
            problems.append(f"{page.key}: {error}")
            entry.limitations = [f"Official page could not be checked on {day}: {error}"]
        else:
            entry.category, entry.last_verified = "verified", day
            entry.identifiers_observed = found["identifiers"]
            entry.evidence = [registry.Evidence(url=found["url"], retrieved_at=day, note="Official documentation")]
        entries.append(entry)
    for model_id, pinned in IN_USE.items():
        try:
            meta = adapters.hf_model(fetcher, model_id)
        except adapters.SourceError as error:
            problems.append(f"{model_id}: {error}")
            continue
        entry = entry_from_hf(meta, model_id.split("/")[0], day, in_use=True, revision=pinned)
        if model_id == "Xenova/distilgpt2":
            entry.detection_evaluation = "used by VERITY's detector; see docs/EVALUATION_REPORT.md"
        entries.append(entry)
    return entries, problems


def metrics(state: dict) -> dict:
    """Counted from the recorded runs and items only."""
    ok = sum(r["succeeded"] for r in state["runs"])
    failed = sum(r["failed"] for r in state["runs"])
    items = state["items"].values()
    return {
        "runs": len(state["runs"]),
        "monitoring_success_rate": round(ok / (ok + failed), 4) if ok + failed else None,
        "last_run": state["runs"][-1]["finished"] if state["runs"] else "",
        "failing_sources": sum(s["failures"] > 0 for s in state["sources"].values()),
        "dead_letter_sources": sum(s["failures"] >= DEAD_LETTER_AFTER for s in state["sources"].values()),
        "models_discovered": sum(i["kind"] == "model-discovered" for i in items),
        "pending": sum(i["status"] == "pending" for i in items),
        "approved": sum(i["status"] == "approved" for i in items),
        "rejected": sum(i["status"] == "rejected" for i in items),
    }


def report(state: dict, entries: list[registry.Entry]) -> str:
    """The periodic intelligence report, in Markdown. Titles come from outside and are escaped."""

    def safe(text: str) -> str:
        return re.sub(r"([\\`*_\[\]<>|])", r"\\\1", text)

    m = metrics(state)
    lines = [f"# VERITY intelligence report, {now()[:10]}", "",
             f"Registry entries: {len(entries)}. Pending review: {m['pending']}. Failing sources: {m['failing_sources']}.", ""]
    pending = sorted((i for i in state["items"].values() if i["status"] == "pending"), key=lambda i: i["kind"])
    lines += [f"- `{i['id']}` {i['kind']}: {safe(i['title'])} ({i['url']}, retrieved {i['retrieved_at'][:10]})" for i in pending]
    lines += ["", "## Failing sources", ""]
    lines += [f"- {safe(name)}: {safe(s['error'])} ({s['failures']} in a row)" for name, s in state["sources"].items() if s["failures"]]
    return "\n".join(lines) + "\n"


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(prog="verity.intelligence.monitor")
    commands = parser.add_subparsers(dest="command", required=True)
    runner = commands.add_parser("run")
    runner.add_argument("--cadence", choices=CADENCES, default=DAILY)
    runner.add_argument("--retry-dead", action="store_true")
    runner.add_argument("--report", type=Path)
    commands.add_parser("seed")
    commands.add_parser("list")
    for name in ("approve", "reject"):
        choice = commands.add_parser(name)
        choice.add_argument("id")
        choice.add_argument("--by", required=True)
        choice.add_argument("--note", default="")
    args = parser.parse_args(argv)
    state, entries = load_state(), registry.load()

    if args.command == "seed":
        if entries:
            print("The registry already exists. Changes now go through review.")
            return 1
        entries, problems = seed(adapters.Fetcher())
        registry.save(entries)
        print(f"registered {len(entries)} entries", *problems, sep="\n")
    elif args.command == "run":
        print(json.dumps(run(args.cadence, state, entries, adapters.Fetcher(), retry_dead=args.retry_dead)))
        registry.write_json(STATE_PATH, state)
        if args.report or args.cadence == MONTHLY:
            (args.report or Path("intelligence-report.md")).write_text(report(state, entries), encoding="utf-8")
    elif args.command == "list":
        for i in state["items"].values():
            if i["status"] == "pending":
                print(i["id"], i["kind"], i["title"].encode("ascii", "replace").decode())
    else:
        try:
            entries = decide(state, entries, args.id, args.command == "approve", args.by, args.note)
        except (KeyError, ValueError) as error:
            print(error)
            return 1
        registry.save(entries)
        registry.write_json(STATE_PATH, state)
        print(f"{args.command}d {args.id}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
