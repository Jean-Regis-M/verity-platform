"""Download openly licensed full papers and theses (human-written, published before 2022).

    python evaluation/fetch_fulltext.py

Papers: Europe PMC open-access research articles, CC BY. Theses: HAL, English, CC BY 4.0 or CC0.
Text and a manifest (identifier, licence, year, discipline, URL, hash) go to evaluation/.cache/fulltext/,
which is not committed. A committed copy of the manifest, without text, records provenance.
"""

from __future__ import annotations

import hashlib
import io
import json
import re
import sys
import time
import xml.etree.ElementTree as ET
from datetime import UTC, datetime
from pathlib import Path

import httpx

ROOT = Path(__file__).resolve().parents[1]
CACHE = ROOT / "evaluation" / ".cache" / "fulltext"
MANIFEST = ROOT / "data" / "benchmarks" / "fulltext_manifest.json"
EPMC = "https://www.ebi.ac.uk/europepmc/webservices/rest"
HAL = "https://api.archives-ouvertes.fr/search/"
PAPERS_PER_FIELD, THESES, MAX_PDF = 40, 40, 15_000_000
MAX_TOTAL = 250_000_000  # bytes received in one run
FIELDS = {"medicine": "clinical OR patient", "computing": '"machine learning" OR algorithm', "environment": "climate OR ecology",
          "social science": "education OR survey OR policy", "engineering": "materials OR engineering"}
KINDS = (("abstract", r"abstract"), ("introduction", r"introduc|background"), ("literature review", r"literature|related work|state of the art"),
         ("method", r"method|material|approach"), ("results", r"result|finding"), ("discussion", r"discussion"), ("conclusion", r"conclu"))


def kind_of(title: str) -> str:
    return next((name for name, pattern in KINDS if re.search(pattern, title, re.I)), "other")


def jats(xml: bytes) -> list[dict]:
    root = ET.fromstring(xml)  # noqa: S314 - Europe PMC only; expat limits entity expansion and fetches nothing external
    for parent in list(root.iter()):
        for child in list(parent):
            if child.tag in {"table-wrap", "fig", "disp-formula", "inline-formula", "xref", "ref-list"}:
                tail = child.tail or ""
                parent.remove(child)
                parent.text = (parent.text or "") + " " + tail
    out = []
    for element in [*root.iter("abstract"), *(root.find("body") if root.find("body") is not None else [])]:
        title = "Abstract" if element.tag == "abstract" else (element.findtext("title") or "")
        text = "\n\n".join(" ".join("".join(p.itertext()).split()) for p in element.iter("p"))
        if len(text.split()) >= 60:
            out.append({"title": title, "kind": kind_of(title), "text": text})
    return out


received = 0


class LimitReached(Exception):
    pass


def count(size: int) -> None:
    global received
    received += size
    if received > MAX_TOTAL:
        raise LimitReached(f"stopped: {received} bytes received, over the {MAX_TOTAL} byte limit")


def cached(identifier: str) -> dict | None:
    path = CACHE / f"{identifier}.json"
    return json.loads(path.read_text(encoding="utf-8")) if path.exists() else None


def save(document: dict) -> None:
    (CACHE / f"{document['id']}.json").write_text(json.dumps(document), encoding="utf-8")


def papers(client: httpx.Client) -> list[dict]:
    out = []
    for field, terms in FIELDS.items():
        query = f'({terms}) AND LICENSE:"cc by" AND OPEN_ACCESS:y AND IN_EPMC:y AND FIRST_PDATE:[2016-01-01 TO 2021-12-31] AND PUB_TYPE:"research-article" AND LANG:eng'
        found = client.get(f"{EPMC}/search", params={"query": query, "format": "json", "pageSize": PAPERS_PER_FIELD * 2, "resultType": "core"}).json()
        taken = 0
        for item in found["resultList"]["result"]:
            pmcid = item.get("pmcid")
            if taken >= PAPERS_PER_FIELD or not pmcid or item.get("license") != "cc by":
                continue
            if kept := cached(pmcid):
                taken += 1
                out.append(kept)
                continue
            try:
                response = client.get(f"{EPMC}/{pmcid}/fullTextXML")
                sections = jats(response.content) if response.status_code == 200 else []
                count(len(response.content))
            except (httpx.HTTPError, ET.ParseError) as error:
                print("skipped", pmcid, type(error).__name__, flush=True)
                continue
            if sum(len(s["text"].split()) for s in sections) < 2000:
                continue
            taken += 1
            out.append({"id": pmcid, "type": "full paper", "discipline": field, "year": int(item["firstPublicationDate"][:4]),
                        "licence": "CC BY", "url": f"https://europepmc.org/article/PMC/{pmcid}", "authors": item.get("authorString", ""),
                        "sections": sections})
            save(out[-1])
            time.sleep(0.2)
    return out


def theses(client: httpx.Client, python_pdf) -> list[dict]:
    params = [("q", "*:*"), ("fq", "docType_s:THESE"), ("fq", "language_s:en"), ("fq", "submitType_s:file"), ("fq", "producedDateY_i:[2008 TO 2021]"),
              ("fq", 'licence_s:("https://creativecommons.org/licenses/by/4.0/" OR "https://creativecommons.org/publicdomain/zero/1.0/")'),
              ("fl", "halId_s,fileMain_s,level0_domain_s,licence_s,producedDateY_i,authFullName_s,uri_s"), ("rows", "200"), ("sort", "docid asc"), ("wt", "json")]
    out = []
    for item in client.get(HAL, params=params).json()["response"]["docs"]:
        if len(out) >= THESES:
            break
        if kept := cached(item["halId_s"]):
            out.append(kept)
            continue
        try:
            with client.stream("GET", item["fileMain_s"]) as response:
                data = bytearray()
                for chunk in response.iter_bytes():
                    data += chunk
                    count(len(chunk))
                    if len(data) > MAX_PDF:
                        break
            if len(data) > MAX_PDF or not data.startswith(b"%PDF"):
                continue
            text = python_pdf(io.BytesIO(bytes(data)))
        except LimitReached as reached:
            print(reached)
            break
        except Exception as error:  # one unreadable thesis must not stop the run
            print("skipped", item["halId_s"], type(error).__name__)
            continue
        if len(text.split()) < 8000:
            continue
        out.append({"id": item["halId_s"], "type": "thesis", "discipline": ",".join(item.get("level0_domain_s", ["unknown"])), "year": item["producedDateY_i"],
                    "licence": "CC0" if "zero" in item["licence_s"] else "CC BY 4.0", "url": item["uri_s"],
                    "authors": ", ".join(item.get("authFullName_s", [])), "sections": [{"title": "Whole thesis", "kind": "whole", "text": text}]})
        save(out[-1])
        time.sleep(0.5)
    return out


def pdf_text(handle) -> str:
    from pypdf import PdfReader

    pages = [page.extract_text() or "" for page in PdfReader(handle).pages[:250]]
    return re.sub(r"(\w)-\n(\w)", r"\1\2", "\n".join(pages))


def main() -> None:
    CACHE.mkdir(parents=True, exist_ok=True)
    with httpx.Client(timeout=90, follow_redirects=True, headers={"User-Agent": "verity-evaluation/1.0"}) as client:
        documents = papers(client)
        print("papers", len(documents), flush=True)
        documents += theses(client, pdf_text)
    write_manifest(documents)


def write_manifest(documents: list[dict]) -> None:
    manifest = []
    for d in documents:
        text = "\n\n".join(s["text"] for s in d["sections"])
        manifest.append({k: d[k] for k in ("id", "type", "discipline", "year", "licence", "url", "authors")}
                        | {"words": len(text.split()), "sha256": hashlib.sha256(text.encode()).hexdigest()})
    MANIFEST.write_text(json.dumps({"retrieved": datetime.now(UTC).isoformat(timespec="seconds"), "documents": manifest}, indent=1), encoding="utf-8")
    print("documents", len(manifest), "words", sum(m["words"] for m in manifest))


if __name__ == "__main__":
    if "--manifest-only" in sys.argv:  # describe what is already downloaded; no network
        write_manifest([json.loads(p.read_text(encoding="utf-8")) for p in sorted(CACHE.glob("*.json"))])
    else:
        main()
