"""Load test of a local or staging VERITY API. It refuses any other host.

    python evaluation/load_test.py                     # starts its own local server
    python evaluation/load_test.py --url http://127.0.0.1:8000

Closed-loop virtual users send synthetic documents. Writes data/benchmarks/load_test.json.
"""

from __future__ import annotations

import argparse
import asyncio
import json
import os
import platform
import random
import socket
import statistics
import subprocess
import sys
import time
from collections import Counter
from datetime import UTC, datetime
from pathlib import Path
from urllib.parse import urlparse

import httpx

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "data" / "benchmarks" / "load_test.json"
VOCABULARY = ("sensor rainfall garden method result model data study measure season bed value reading analysis compare "
              "volunteer evening record show increase reduce error sample field design limit future work we the a of in and").split()
ENDPOINTS = [("/v1/writing/analyze", 4), ("/v1/ai-detection/check", 3), ("/v1/similarity/check", 2), ("/v1/rewrite", 1)]
# name, list of (virtual users, seconds)
STAGES = [("smoke", [(1, 10)]), ("baseline", [(4, 30)]), ("gradual", [(2, 10), (8, 10), (16, 10), (32, 10)]),
          ("sustained", [(16, 90)]), ("burst", [(64, 15)]), ("recovery", [(4, 30)])]


def document(rng: random.Random, words: int) -> str:
    out = []
    while words > 0:
        n = rng.randint(8, 24)
        out.append(" ".join(rng.choice(VOCABULARY) for _ in range(n)).capitalize() + ".")
        words -= n
    return " ".join(out)


def process_stats(pid: int) -> tuple[float, float] | None:
    """(CPU seconds, resident MB) of the server; Windows or Linux."""
    try:
        if os.name == "nt":
            script = f"$p=Get-Process -Id {pid}; \"$($p.TotalProcessorTime.TotalSeconds) $($p.WorkingSet64)\""
            out = subprocess.run(["powershell", "-NoProfile", "-Command", script], capture_output=True, text=True, timeout=20)  # noqa: S603, S607
            cpu, rss = out.stdout.replace(",", ".").split()
            return float(cpu), float(rss) / 2**20
        fields = Path(f"/proc/{pid}/stat").read_text().rsplit(")", 1)[1].split()
        ticks = os.sysconf("SC_CLK_TCK")
        return (int(fields[11]) + int(fields[12])) / ticks, int(fields[21]) * os.sysconf("SC_PAGE_SIZE") / 2**20
    except (OSError, ValueError, subprocess.SubprocessError):
        return None


async def user(client: httpx.AsyncClient, stop: float, seed: int, documents: list[str], seen: list) -> None:
    rng = random.Random(seed)
    paths, weights = zip(*ENDPOINTS, strict=True)
    while time.monotonic() < stop:
        path = rng.choices(paths, weights)[0]
        started = time.perf_counter()
        try:
            status = str((await client.post(path, json={"text": rng.choice(documents)})).status_code)
        except httpx.HTTPError as error:
            status = type(error).__name__
        seen.append((path, status, time.perf_counter() - started))


def summary(seen: list, seconds: float) -> dict:
    times = sorted(s for _, status, s in seen if status == "200")
    at = lambda q: round(1000 * times[min(len(times) - 1, int(q * len(times)))], 1) if times else None  # noqa: E731
    errors = Counter(status for _, status, _ in seen if status != "200")
    return {"requests": len(seen), "successful_per_second": round(len(times) / seconds, 2), "p50_ms": at(0.50), "p95_ms": at(0.95),
            "p99_ms": at(0.99), "mean_ms": round(1000 * statistics.fmean(times), 1) if times else None,
            "error_rate": round(sum(errors.values()) / len(seen), 4) if seen else None, "errors": dict(errors)}


async def run(url: str, pid: int | None) -> list[dict]:
    rng = random.Random(1)
    documents = [document(rng, n) for n in (150, 400, 400, 1000, 1000, 3000)]
    results = []
    async with httpx.AsyncClient(base_url=url, timeout=60, limits=httpx.Limits(max_connections=200)) as client:
        for name, steps in STAGES:
            seen: list = []
            before = process_stats(pid) if pid else None
            peak, started = 0.0, time.monotonic()
            for users, seconds in steps:
                stop = time.monotonic() + seconds
                tasks = [asyncio.create_task(user(client, stop, 1000 * users + i, documents, seen)) for i in range(users)]
                while not all(t.done() for t in tasks):
                    await asyncio.sleep(5)
                    if pid and (now := await asyncio.to_thread(process_stats, pid)):
                        peak = max(peak, now[1])
                await asyncio.gather(*tasks)
            elapsed = time.monotonic() - started
            after = process_stats(pid) if pid else None
            row = {"stage": name, "users": "->".join(str(u) for u, _ in steps), "seconds": round(elapsed, 1), **summary(seen, elapsed),
                   "server_cpu_cores_used": round((after[0] - before[0]) / elapsed, 2) if before and after else None,
                   "server_peak_rss_mb": round(peak) if peak else None,
                   "by_endpoint": {p: summary([s for s in seen if s[0] == p], elapsed) for p, _ in ENDPOINTS}}
            results.append(row)
            print({k: v for k, v in row.items() if k != "by_endpoint"}, flush=True)
    return results


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--url")
    url = parser.parse_args().url
    server = None
    if url and urlparse(url).hostname not in {"127.0.0.1", "localhost", "::1"} and "staging" not in (urlparse(url).hostname or ""):
        sys.exit("Refusing to load a host that is not local or staging.")
    if not url:
        with socket.socket() as s:
            s.bind(("127.0.0.1", 0))
            port = s.getsockname()[1]
        url = f"http://127.0.0.1:{port}"
        env = {**os.environ, "PYTHONPATH": str(ROOT / "services" / "api"), "RATE_LIMIT_PER_MINUTE": "1000000"}
        # the venv launcher on Windows starts a child; measure the base interpreter directly
        python = getattr(sys, "_base_executable", sys.executable)
        env["PYTHONPATH"] += os.pathsep + os.pathsep.join(p for p in sys.path if p.endswith("site-packages"))
        server = subprocess.Popen([python, "-m", "uvicorn", "verity.api.main:app", "--port", str(port), "--log-level", "warning"], env=env)  # noqa: S603
        for _ in range(120):
            try:
                httpx.get(f"{url}/health", timeout=1)
                break
            except httpx.HTTPError:
                time.sleep(0.5)
    try:
        results = asyncio.run(run(url, server.pid if server else None))
        healthy = httpx.get(f"{url}/health", timeout=10).status_code == 200
    finally:
        if server:
            server.terminate()
    OUT.write_text(json.dumps({
        "generated_at": datetime.now(UTC).isoformat(timespec="seconds"),
        "target": "local server, one uvicorn worker, load generator on the same machine",
        "machine": {"processor": platform.processor(), "logical_cpus": os.cpu_count(), "system": platform.platform()},
        "workload": {"endpoints_and_weights": ENDPOINTS, "document_words": [150, 400, 400, 1000, 1000, 3000],
                     "users": "closed loop, no think time", "similarity": "local corpus, no public sources"},
        "stages": results, "healthy_after": healthy,
    }, indent=1), encoding="utf-8")


if __name__ == "__main__":
    main()
