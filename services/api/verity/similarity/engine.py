"""Similarity analysis: turn candidate sources into traceable, classified matches.

Three kinds of evidence are kept apart:
  * exact / near-exact passages found by token alignment (textual overlap),
  * close-paraphrase candidates found by shared vocabulary in one sentence,
  * semantic candidates, computed in the browser and never counted as copying.
None of them is a finding of misconduct.
"""

from __future__ import annotations

import re
from datetime import UTC, datetime
from functools import lru_cache

from ..text import STOPWORDS, sentences, tokens, words
from ..writing.protect import find_protected
from . import providers
from .align import Passage, align
from .corpus import Corpus, Source
from .fingerprint import LSH, jaccard_estimate, minhash, shingles
from .lexical import BM25, terms, tfidf_cosine

COMMON_EXPRESSIONS = [
    "on the other hand", "at the same time", "as well as the", "in the context of", "as a result of",
    "the results of this study", "plays an important role in", "it is important to note that",
    "the purpose of this study is to", "has been shown to be", "in the united states of america",
    "the rest of this paper is organized as follows", "further research is needed to",
]
_BOILERPLATE = re.compile(
    r"all rights reserved|no part of this publication|the authors? declare no (?:competing|conflict)|"
    r"terms and conditions|creative commons|this research received no (?:specific )?(?:external )?funding",
    re.I,
)


@lru_cache(maxsize=256)
def _prepare(body: str):
    """Tokenise, sign and index a source once; corpus documents are reused across requests."""
    toks = tokens(body)
    sents = sentences(body)
    index_terms = [terms([t.norm for t in tokens(s.text)]) for s in sents]
    return toks, minhash(shingles([t.norm for t in toks])), sents, index_terms, BM25(index_terms)


def _search_queries(text: str, limit: int) -> list[str]:
    """Pick the most distinctive sentences to use as search queries."""
    scored = []
    for s in sentences(text):
        toks = [t.norm for t in tokens(s.text)]
        content = [t for t in toks if t not in STOPWORDS and len(t) > 3]
        if len(content) >= 5:
            scored.append((sum(len(t) for t in set(content)) / len(toks) * min(len(content), 14), s))
    chosen = [s for _, s in sorted(scored, key=lambda x: -x[0])[:limit]]
    queries = []
    for s in sorted(chosen, key=lambda s: s.start):
        content = [t.norm for t in tokens(s.text) if t.norm not in STOPWORDS and len(t.norm) > 3]
        queries.append(" ".join(content[:12]))
    return queries or [" ".join(words(text)[:12])]


_SENTENCE_EDGE = re.compile(r"[.!?][\"”')\]]*\s+(?=[A-Z\"“])|\n\s*\n")


def _attribution(text: str, start: int, end: int, source: Source, protected) -> dict:
    """Is the passage quoted, and is there a citation next to it?"""
    quoted = any(p.kind == "quotation" and p.start <= start + 1 and p.end >= end - 1 for p in protected)
    # A citation attributes a passage only from within the same sentence(s) (or just after the full stop):
    # one belonging to an earlier sentence says nothing about this one.
    edges = [m.end() for m in _SENTENCE_EDGE.finditer(text, 0, start)]
    window_start = edges[-1] if edges else 0
    sentence_edge = _SENTENCE_EDGE.search(text, max(start, end - 2))
    window_end = sentence_edge.end() + 40 if sentence_edge else len(text)
    citations = [p for p in protected if p.kind == "citation" and p.end > window_start and p.start <= window_end]
    surname = source.author.split(",")[0].split()[-1] if source.author.strip() else ""
    named = bool(surname and len(surname) > 2 and surname != "contributors"
                 and re.search(rf"\b{re.escape(surname)}\b", text[window_start:window_end]))
    return {"quoted": quoted, "cited": bool(citations) or named,
            "citation": citations[0].text if citations else ""}


def classify(text: str, start: int, end: int, *, exact: bool, matched_tokens: int,
             attribution: dict, in_references: bool) -> tuple[str, str, str]:
    """Return (match type, explanation, recommendation)."""
    passage = text[start:end]
    flat = " ".join(w.lower() for w in words(passage))
    if in_references:
        return ("bibliographic-reference", "The overlap is inside the reference list.",
                "No action needed; reference entries are expected to match.")
    if attribution["quoted"] and attribution["cited"]:
        return ("direct-quotation", "Quoted and accompanied by a citation.",
                "Check the quotation is accurate and the citation points to this source.")
    if attribution["quoted"]:
        return ("uncited-quotation", "In quotation marks, but no citation was found nearby.",
                "Add a citation naming the source.")
    if _BOILERPLATE.search(passage):
        return ("boilerplate", "Standard template wording.",
                "Usually acceptable; follow your publisher's or institution's template rules.")
    if matched_tokens <= 14 and any(e in flat or flat in e for e in COMMON_EXPRESSIONS):
        return ("common-expression", "A stock academic phrase that many authors use.", "No action usually needed.")
    content = [w for w in words(passage) if w.lower() not in STOPWORDS]
    capitalised = sum(w[0].isupper() for w in content)
    if matched_tokens <= 12 and content and capitalised / len(content) > 0.7:
        return ("technical-terminology", "Mostly names or established terms.",
                "Keep the terminology; cite if the framing comes from the source.")
    if attribution["cited"]:
        if exact:
            return ("exact-match-cited", "Wording is identical and cited, but not marked as a quotation.",
                    "Put the wording in quotation marks, or paraphrase it in your own words and keep the citation.")
        return ("attributed-paraphrase", "Close to the source wording and cited.",
                "Check the paraphrase is faithful and sufficiently your own.")
    if exact:
        return ("unattributed-exact", "Identical wording with no quotation marks or citation nearby.",
                "Quote it and cite the source, or remove it.")
    return ("unattributed-close-paraphrase", "Closely follows the source with no citation nearby.",
            "Cite the source. Rewording alone does not remove the need for attribution.")


def analyse(text: str, sources: list[tuple[Source, str]], *, exclude_quotes: bool = False,
            exclude_bibliography: bool = True) -> dict:
    """Align the text against candidate sources. `sources` pairs each with its discovery route."""
    protected = find_protected(text)
    query_tokens = tokens(text)
    reference_start = next((p.start for p in protected if p.kind == "reference"), len(text))
    excluded = []
    if exclude_bibliography and reference_start < len(text):
        excluded.append((reference_start, len(text)))
    if exclude_quotes:
        excluded += [(p.start, p.end) for p in protected if p.kind == "quotation"]

    query_sentences = sentences(text)
    query_terms = [t.norm for t in query_tokens]
    signature = minhash(shingles(query_terms))
    lsh = LSH()
    source_data = []
    for index, (source, route) in enumerate(sources):
        source_toks, sig = _prepare(source.text)[:2]
        lsh.add(str(index), sig)
        source_data.append((source, route, source_toks, sig))
    near = lsh.query(signature)

    matches: list[dict] = []
    for index, (source, route, source_toks, sig) in enumerate(source_data):
        found: list[tuple[int, int, str, Passage | None, float, int, int]] = []
        for p in align(query_tokens, source_toks):
            start, end = query_tokens[p.q_first].start, query_tokens[p.q_last].end
            s_start, s_end = source_toks[p.s_first].start, source_toks[p.s_last].end
            found.append((start, end, "exact" if p.exact else "near", p, p.identity, s_start, s_end))

        # sentence-level close paraphrase: shared vocabulary without long identical runs
        source_sentences, index_terms, ranker = _prepare(source.text)[2:]
        if source_sentences:
            for qs in query_sentences:
                if any(qs.start < f[1] and qs.end > f[0] for f in found):
                    continue
                q_terms = terms([t.norm for t in tokens(qs.text)])
                if len(set(q_terms)) < 7:
                    continue
                for best, _score in ranker.rank(q_terms, limit=3):
                    a, b = set(q_terms), set(index_terms[best])
                    overlap = len(a & b) / len(a | b) if a | b else 0.0
                    containment = len(a & b) / len(a)
                    if overlap >= 0.42 and containment >= 0.6:
                        ss = source_sentences[best]
                        found.append((qs.start, qs.end, "paraphrase", None, overlap, ss.start, ss.end))
                        break

        for start, end, kind, passage, score, s_start, s_end in found:
            if any(start >= a and end <= b for a, b in excluded):
                continue
            count = len(tokens(text[start:end]))
            attribution = _attribution(text, start, end, source, protected)
            match_type, explanation, advice = classify(
                text, start, end, exact=kind == "exact", matched_tokens=count,
                attribution=attribution, in_references=start >= reference_start,
            )
            matches.append({
                "start": start, "end": end, "passage": text[start:end],
                "source_start": s_start, "source_end": s_end, "source_passage": source.text[s_start:s_end],
                "alignment": kind, "similarity": round(score, 3), "matched_tokens": passage.matched if passage else count,
                "type": match_type, "explanation": explanation, "recommendation": advice,
                "attribution": attribution, "source": source.meta(), "discovery": route,
                "near_duplicate_candidate": str(index) in near,
                "document_jaccard": round(jaccard_estimate(signature, sig), 3),
            })

    # one primary source per region; other sources are listed as alternatives
    rank = {"exact": 0, "near": 1, "paraphrase": 2}
    matches.sort(key=lambda m: (rank[m["alignment"]], -m["matched_tokens"], -m["similarity"]))
    primary: list[dict] = []
    for match in matches:
        clash = next((p for p in primary if
                      min(p["end"], match["end"]) - max(p["start"], match["start"])
                      > 0.6 * (match["end"] - match["start"])), None)
        if clash:
            if match["source"]["key"] != clash["source"]["key"] and len(clash.setdefault("also_in", [])) < 3:
                clash["also_in"].append({"title": match["source"]["title"], "url": match["source"]["url"]})
            continue
        primary.append(match)
    primary.sort(key=lambda m: m["start"])

    total = sum(1 for t in query_tokens if not any(a <= t.start < b for a, b in excluded))

    def covered(predicate) -> float:
        n = sum(1 for t in query_tokens
                if not any(a <= t.start < b for a, b in excluded)
                and any(m["start"] <= t.start < m["end"] and predicate(m) for m in primary))
        return round(100 * n / total, 1) if total else 0.0

    expected = {"direct-quotation", "bibliographic-reference", "common-expression", "boilerplate", "technical-terminology"}
    by_source: dict[str, dict] = {}
    for m in primary:
        entry = by_source.setdefault(m["source"]["key"], {**m["source"], "discovery": m["discovery"], "matches": 0, "matched_tokens": 0})
        entry["matches"] += 1
        entry["matched_tokens"] += m["matched_tokens"]
    for source, _route, toks, _sig in source_data:
        if source.key in by_source:
            by_source[source.key]["tfidf_cosine"] = round(tfidf_cosine(terms(query_terms), terms([t.norm for t in toks])), 3)

    paragraph_scores = []
    for match_group in re.finditer(r"\S(?:.|\n(?!\s*\n))*", text):
        start, end = match_group.start(), match_group.end()
        inside = [t for t in query_tokens if start <= t.start < end]
        if inside:
            hit = sum(1 for t in inside if any(m["start"] <= t.start < m["end"] for m in primary))
            paragraph_scores.append({"start": start, "end": end, "overlap_percent": round(100 * hit / len(inside), 1)})

    return {
        "matches": primary,
        "sources": sorted(by_source.values(), key=lambda s: -s["matched_tokens"]),
        "summary": {
            "tokens_analysed": total,
            "textual_overlap_percent": covered(lambda m: m["alignment"] != "paraphrase"),
            "paraphrase_candidate_percent": covered(lambda m: m["alignment"] == "paraphrase"),
            "needs_attention_percent": covered(lambda m: m["type"] not in expected),
            "sources_compared": len(sources),
            "sources_matched": len(by_source),
        },
        "paragraphs": paragraph_scores,
    }


async def check(text: str, corpus: Corpus, *, references: list[Source] | None = None, live: bool = True,
                provider_names: list[str] | None = None, exclude_quotes: bool = False,
                exclude_bibliography: bool = True, max_queries: int = 4) -> dict:
    gathered: list[tuple[Source, str]] = [(s, "user-supplied reference") for s in references or []]
    gathered += [(s, "indexed corpus") for s in corpus.candidates(text)]
    status: dict = {}
    queries: list[str] = []
    if live:
        names = [n for n in (provider_names or providers.available()) if n in providers.available()]
        queries = _search_queries(text, max_queries)
        found, status = await providers.discover(queries, names)
        seen = {s.key for s, _ in gathered}
        gathered += [(s, "live source discovery") for s in found if s.key not in seen]

    result = analyse(text, gathered, exclude_quotes=exclude_quotes, exclude_bibliography=exclude_bibliography)
    stats = corpus.stats()
    # candidate passages the browser can compare by meaning
    ranked = BM25([terms([t.norm for t in tokens(s.text[:8000])]) for s, _ in gathered]).rank(
        terms([t.norm for t in tokens(text)]), limit=6) if gathered else []
    result["semantic_candidates"] = [
        {"source": gathered[i][0].meta(), "discovery": gathered[i][1],
         "sentences": [s.text for s in sentences(gathered[i][0].text[:6000]) if len(words(s.text)) >= 8][:40]}
        for i, _ in ranked
    ]
    result["coverage"] = {
        "checked_at": datetime.now(UTC).isoformat(timespec="seconds"),
        "indexed_corpus_documents": stats["documents"],
        "indexed_collections": {k: v["documents"] for k, v in stats["collections"].items()},
        "live_discovery": live,
        "providers": status,
        "search_queries": queries,
        "statement": (
            "Compared only against the small built-in corpus, the references you supplied and the public search "
            "results listed here. This is not the whole web, not the full academic literature, and not any private "
            "student-paper archive. No match does not prove originality."
        ),
    }
    return result
