"""Live source discovery through public, documented APIs.

Only fixed API hosts are contacted: no user-supplied URL is ever fetched, which
rules out server-side request forgery. Retrieved text is treated purely as data
to align against; it is never interpreted as instructions.
"""

from __future__ import annotations

import asyncio
import html
import logging
import os
import re
import xml.etree.ElementTree as ET
from datetime import UTC, datetime

import httpx

from .corpus import Source

log = logging.getLogger("verity.providers")


def user_agent() -> str:
    """Identify the service to source APIs.

    Wikimedia asks automated clients to give a contact address. The operator sets it
    with CONTACT_URL and withdraws it by removing that variable; nothing is built in.
    """
    contact = os.getenv("CONTACT_URL", "").strip()
    if contact and contact.isprintable() and len(contact) <= 200:
        return f"verity-platform/1.0 (+{contact})"
    return "verity-platform/1.0 (writing-originality checker)"
MAX_RESPONSE = 3_000_000


def _today() -> str:
    return datetime.now(UTC).date().isoformat()


def _clean(value: str | None) -> str:
    return " ".join(html.unescape(re.sub(r"<[^>]+>", " ", value or "")).split())


async def _get(client: httpx.AsyncClient, url: str, params: dict, headers: dict | None = None) -> httpx.Response:
    response = await client.get(url, params=params, headers=headers)
    response.raise_for_status()
    if len(response.content) > MAX_RESPONSE:
        raise ValueError("response too large")
    return response


async def wikipedia(client: httpx.AsyncClient, query: str) -> list[Source]:
    api = "https://en.wikipedia.org/w/api.php"
    titles: list[str] = []
    for size in (6, 3):  # the search requires every term, so narrow the query if nothing matches
        found = (await _get(client, api, {"action": "query", "list": "search", "format": "json", "srlimit": 2,
                                          "srsearch": " ".join(query.split()[:size])[:280]})).json()
        titles = [hit["title"] for hit in found.get("query", {}).get("search", [])]
        if titles:
            break
    sources = []
    for title in titles:  # full plain-text extracts are served one page at a time
        data = (await _get(client, api, {"action": "query", "prop": "extracts", "explaintext": 1,
                                         "titles": title, "format": "json", "redirects": 1})).json()
        for page in data.get("query", {}).get("pages", {}).values():
            if page.get("extract"):
                sources.append(Source(
                    key=f"wikipedia:{page['pageid']}", title=page["title"], text=page["extract"][:60_000],
                    url=f"https://en.wikipedia.org/?curid={page['pageid']}", collection="Wikipedia",
                    author="Wikipedia contributors", licence="CC BY-SA 4.0", retrieved_at=_today(),
                ))
    return sources


async def openalex(client: httpx.AsyncClient, query: str) -> list[Source]:
    params = {"search": query[:200], "per-page": 4,
              "select": "id,doi,title,publication_date,authorships,abstract_inverted_index"}
    if key := os.getenv("OPENALEX_API_KEY"):
        params["api_key"] = key
    data = (await _get(client, "https://api.openalex.org/works", params)).json()
    sources = []
    for work in data.get("results", []):
        index = work.get("abstract_inverted_index")
        if not index:
            continue
        positions = sorted((p, word) for word, places in index.items() for p in places)
        sources.append(Source(
            key=work["id"], title=_clean(work.get("title")), text=_clean(" ".join(w for _, w in positions)),
            url=work.get("doi") or work["id"], published=work.get("publication_date") or "",
            author=", ".join(a["author"]["display_name"] for a in (work.get("authorships") or [])[:4]),
            collection="OpenAlex (abstract)", licence="CC0 metadata", retrieved_at=_today(),
        ))
    return sources


async def crossref(client: httpx.AsyncClient, query: str) -> list[Source]:
    params = {"query.bibliographic": query[:250], "rows": 4, "filter": "has-abstract:true",
              "select": "DOI,title,abstract,author,issued"}
    data = (await _get(client, "https://api.crossref.org/works", params)).json()
    sources = []
    for item in data.get("message", {}).get("items", []):
        abstract = _clean(item.get("abstract"))
        if not abstract:
            continue
        date = (item.get("issued", {}).get("date-parts") or [[None]])[0]
        sources.append(Source(
            key=f"doi:{item['DOI']}", title=_clean((item.get("title") or [""])[0]), text=abstract,
            url=f"https://doi.org/{item['DOI']}", published="-".join(str(p) for p in date if p),
            author=", ".join(f"{a.get('given', '')} {a.get('family', '')}".strip() for a in item.get("author", [])[:4]),
            collection="Crossref (abstract)", licence="publisher abstract", retrieved_at=_today(),
        ))
    return sources


async def arxiv(client: httpx.AsyncClient, query: str) -> list[Source]:
    terms = [w for w in re.findall(r"[A-Za-z]{4,}", query)][:8]
    if not terms:
        return []
    response = await _get(client, "https://export.arxiv.org/api/query",
                          {"search_query": " AND ".join(f"all:{t}" for t in terms[:4]), "max_results": 4})
    if b"<!DOCTYPE" in response.content[:500] or b"<!ENTITY" in response.content:
        raise ValueError("unexpected XML declaration")
    ns = {"a": "http://www.w3.org/2005/Atom"}
    sources = []
    for entry in ET.fromstring(response.content).findall("a:entry", ns):  # noqa: S314 (entities rejected above)
        link = entry.findtext("a:id", "", ns)
        sources.append(Source(
            key=link, title=_clean(entry.findtext("a:title", "", ns)),
            text=_clean(entry.findtext("a:summary", "", ns)), url=link.replace("http://", "https://"),
            published=entry.findtext("a:published", "", ns)[:10],
            author=", ".join(a.findtext("a:name", "", ns) for a in entry.findall("a:author", ns)[:4]),
            collection="arXiv (abstract)", licence="arXiv metadata, CC0", retrieved_at=_today(),
        ))
    return sources


async def semantic_scholar(client: httpx.AsyncClient, query: str) -> list[Source]:
    headers = {"x-api-key": key} if (key := os.getenv("SEMANTIC_SCHOLAR_API_KEY")) else None
    data = (await _get(client, "https://api.semanticscholar.org/graph/v1/paper/search",
                       {"query": query[:200], "limit": 4, "fields": "title,abstract,url,year,authors"}, headers)).json()
    return [
        Source(key=f"s2:{p['paperId']}", title=_clean(p.get("title")), text=_clean(p["abstract"]),
               url=p.get("url") or "", published=str(p.get("year") or ""),
               author=", ".join(a["name"] for a in (p.get("authors") or [])[:4]),
               collection="Semantic Scholar (abstract)", licence="Semantic Scholar API terms", retrieved_at=_today())
        for p in data.get("data", []) if p.get("abstract")
    ]


async def core(client: httpx.AsyncClient, query: str) -> list[Source]:
    data = (await _get(client, "https://api.core.ac.uk/v3/search/works/", {"q": query[:200], "limit": 4},
                       {"Authorization": f"Bearer {os.environ['CORE_API_KEY']}"})).json()
    return [
        Source(key=f"core:{w['id']}", title=_clean(w.get("title")), text=_clean(w.get("abstract"))[:60_000],
               url=f"https://core.ac.uk/works/{w['id']}", published=str(w.get("yearPublished") or ""),
               collection="CORE", licence="see CORE terms", retrieved_at=_today())
        for w in data.get("results", []) if w.get("abstract")
    ]


PROVIDERS = {"wikipedia": wikipedia, "openalex": openalex, "crossref": crossref, "arxiv": arxiv,
             "semanticscholar": semantic_scholar, "core": core}


def available() -> list[str]:
    """Providers usable with the current configuration."""
    names = ["wikipedia", "openalex", "crossref", "arxiv"]
    if os.getenv("SEMANTIC_SCHOLAR_API_KEY"):
        names.append("semanticscholar")
    if os.getenv("CORE_API_KEY"):
        names.append("core")
    return names


async def discover(queries: list[str], names: list[str], *, timeout: float = 12.0) -> tuple[list[Source], dict]:
    """Query providers concurrently. A failing provider is reported, never fatal."""
    status: dict[str, dict] = {n: {"ok": 0, "failed": 0, "results": 0, "error": ""} for n in names}
    found: dict[str, Source] = {}

    async with httpx.AsyncClient(timeout=8.0, headers={"User-Agent": user_agent()}, follow_redirects=False) as client:
        async def run(name: str) -> None:
            for query in queries:  # sequential per provider: be a polite client
                try:
                    sources = await PROVIDERS[name](client, query)
                except (httpx.HTTPError, ValueError, KeyError, ET.ParseError) as error:
                    status[name]["failed"] += 1
                    code = getattr(getattr(error, "response", None), "status_code", None)
                    status[name]["error"] = f"HTTP {code}" if code else type(error).__name__
                    log.warning("provider %s failed: %s", name, status[name]["error"])
                    if code == 429:
                        break
                    continue
                status[name]["ok"] += 1
                for source in sources:
                    if source.text and source.key not in found:
                        found[source.key] = source
                        status[name]["results"] += 1

        tasks = [asyncio.create_task(run(n)) for n in names if n in PROVIDERS]
        if tasks:
            _done, pending = await asyncio.wait(tasks, timeout=timeout)
            for task in pending:
                task.cancel()
    return list(found.values()), status
