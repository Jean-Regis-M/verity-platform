"""Provider adapters: one guarded way out to the network, and one small reader per kind of source.

Everything returned is untrusted data. It is trimmed, typed and stored; never executed or obeyed.
"""

from __future__ import annotations

import os
import re
import time
import xml.etree.ElementTree as ET
from urllib.parse import quote, urljoin, urlsplit

import httpx

from ..similarity.providers import user_agent
from .sources import ALLOWED_HOSTS

MAX_BYTES = 6_000_000
RETRY_STATUS = {429, 500, 502, 503, 504}


class SourceError(Exception):
    """A source could not be read. The message is safe to log and show."""


class Fetcher:
    """Timeouts, bounded retries, per-host spacing, a size limit and a fixed host list."""

    def __init__(self, client: httpx.Client | None = None, *, retries: int = 2, min_interval: float = 0.4,
                 sleep=time.sleep) -> None:
        self.client = client or httpx.Client(timeout=20.0, follow_redirects=False)
        self.retries, self.min_interval, self.sleep = retries, min_interval, sleep
        self._last: dict[str, float] = {}

    def request(self, url: str, *, params: dict | None = None, json: dict | None = None) -> httpx.Response:
        for _ in range(5):  # redirects
            host = self._check(url)
            response = self._send(host, url, params, json)
            if response.status_code not in (301, 302, 303, 307, 308):
                return response
            url, params = urljoin(url, response.headers.get("location", "")), None
        raise SourceError("too many redirects")

    def _check(self, url: str) -> str:
        parts = urlsplit(url)
        if parts.scheme != "https" or parts.hostname not in ALLOWED_HOSTS or parts.port not in (None, 443):
            raise SourceError(f"refused address: {parts.scheme}://{parts.hostname}")
        return parts.hostname

    def _send(self, host: str, url: str, params: dict | None, json: dict | None) -> httpx.Response:
        headers = {"User-Agent": user_agent()}
        if host == "huggingface.co" and (token := os.getenv("HF_TOKEN")):
            headers["Authorization"] = f"Bearer {token}"  # only ever sent to huggingface.co
        for attempt in range(self.retries + 1):
            wait = self.min_interval - (time.monotonic() - self._last.get(host, 0.0))
            if wait > 0:
                self.sleep(wait)
            self._last[host] = time.monotonic()
            try:
                response = self.client.request("POST" if json is not None else "GET", url, params=params, json=json,
                                               headers=headers)
            except httpx.HTTPError as error:
                problem = type(error).__name__
            else:
                if response.status_code < 400:
                    if len(response.content) > MAX_BYTES:
                        raise SourceError("response too large")
                    return response
                problem = f"HTTP {response.status_code}"
                if response.status_code not in RETRY_STATUS:
                    break
            if attempt < self.retries:
                self.sleep(2 ** attempt)
        raise SourceError(problem)

    def get_json(self, url: str, **kwargs):
        try:
            return self.request(url, **kwargs).json()
        except ValueError as error:
            raise SourceError("response was not JSON") from error


def _text(value, limit: int = 200) -> str:
    return " ".join(str(value or "").split())[:limit]


def read_page(fetcher: Fetcher, url: str, term: str, pattern: str) -> dict:
    response = fetcher.request(url)
    body = response.text
    identifiers = sorted({m.lower() for m in re.findall(pattern, body, re.IGNORECASE)}) if pattern else []
    return {"url": str(response.url), "term_found": term.lower() in body.lower(), "identifiers": identifiers[:200]}


def _license(tags: list[str]) -> str:
    return next((_text(t.split(":", 1)[1], 60) for t in tags if t.startswith("license:")), "")


def hf_model(fetcher: Fetcher, model_id: str) -> dict:
    """Metadata for one repository. No weights or code are downloaded."""
    data = fetcher.get_json(f"https://huggingface.co/api/models/{quote(model_id, safe='/')}")
    tags = [str(t) for t in data.get("tags") or []]
    config = data.get("config") or {}
    files = [str(f.get("rfilename", "")) for f in data.get("siblings") or []]
    parameters = (data.get("safetensors") or {}).get("total")
    return {
        "model_id": _text(data.get("id")),
        "revision": _text(data.get("sha"), 64),
        "license": _license(tags),
        "gated": bool(data.get("gated")),
        "pipeline": _text(data.get("pipeline_tag"), 60),
        "library": _text(data.get("library_name"), 60),
        "architectures": [_text(a, 80) for a in (config.get("architectures") or [])[:4]],
        "parameters": parameters if isinstance(parameters, int) else None,
        "custom_code": "auto_map" in config or "custom_code" in tags or any(f.endswith(".py") for f in files),
        "pickle_weights": any(f.endswith((".bin", ".pt", ".pth", ".pkl", ".ckpt")) for f in files),
        "safe_weights": any(f.endswith((".safetensors", ".onnx", ".gguf")) for f in files),
        "has_card": "README.md" in files,
        "repository_created": _text(data.get("createdAt"), 10),
        "last_modified": _text(data.get("lastModified"), 10),
        "url": f"https://huggingface.co/{quote(_text(data.get('id')), safe='/')}",
    }


def hf_newest(fetcher: Fetcher, author: str, limit: int = 15) -> list[str]:
    data = fetcher.get_json("https://huggingface.co/api/models",
                            params={"author": author, "sort": "createdAt", "direction": -1, "limit": limit})
    return [_text(m.get("id")) for m in data if m.get("id")]


def hf_datasets(fetcher: Fetcher, query: str, limit: int = 10) -> list[dict]:
    data = fetcher.get_json("https://huggingface.co/api/datasets",
                            params={"search": query, "sort": "downloads", "direction": -1, "limit": limit})
    return [{"id": _text(d.get("id")), "license": _license([str(t) for t in d.get("tags") or []]),
             "url": f"https://huggingface.co/datasets/{quote(_text(d.get('id')), safe='/')}"} for d in data if d.get("id")]


def arxiv_recent(fetcher: Fetcher, query: str, limit: int = 8) -> list[dict]:
    words = " AND ".join(f"all:{w}" for w in re.findall(r"[A-Za-z-]{3,}", query)[:6])
    body = fetcher.request("https://export.arxiv.org/api/query",
                           params={"search_query": words, "sortBy": "submittedDate", "sortOrder": "descending",
                                   "max_results": limit}).content
    if b"<!DOCTYPE" in body[:500] or b"<!ENTITY" in body:
        raise SourceError("unexpected XML declaration")
    ns = {"a": "http://www.w3.org/2005/Atom"}
    try:
        entries = ET.fromstring(body).findall("a:entry", ns)  # noqa: S314 (entities rejected above)
    except ET.ParseError as error:
        raise SourceError("unreadable XML") from error
    return [{"id": _text(e.findtext("a:id", "", ns)).rsplit("/", 1)[-1],
             "title": _text(e.findtext("a:title", "", ns), 300),
             "published": _text(e.findtext("a:published", "", ns), 10),
             "url": _text(e.findtext("a:id", "", ns)).replace("http://", "https://")} for e in entries]


def osv_advisories(fetcher: Fetcher, ecosystem: str, name: str, version: str) -> list[dict]:
    data = fetcher.get_json("https://api.osv.dev/v1/query",
                            json={"package": {"ecosystem": ecosystem, "name": name}, "version": version})
    return [{"id": _text(v.get("id"), 60), "package": name, "version": version, "summary": _text(v.get("summary"), 300),
             "url": f"https://osv.dev/vulnerability/{quote(_text(v.get('id'), 60))}"} for v in data.get("vulns", [])]
