import asyncio

import httpx
import pytest

from verity.similarity import providers
from verity.similarity.align import align
from verity.similarity.corpus import Corpus, Source
from verity.similarity.engine import analyse, check
from verity.similarity.fingerprint import LSH, jaccard_estimate, minhash, shingles, winnow
from verity.similarity.lexical import BM25, tfidf_cosine
from verity.text import tokens

PASSAGE = (
    "Photosynthesis converts light energy into chemical energy that later fuels the metabolism of the "
    "organism, releasing oxygen as a by-product of splitting water molecules inside the chloroplast."
)
OTHER = "My neighbour repairs old bicycles on the weekend and keeps the spare chains in a biscuit tin by the door."
SOURCE = Source(key="s1", title="Plants", text=f"Plants are alive. {PASSAGE} They grow.", url="https://example.org",
                author="Rivera, Ana", collection="test")


def run(text, **kw):
    return analyse(text, [(SOURCE, "test")], **kw)


def types(text):
    return [m["type"] for m in run(text)["matches"]]


def test_winnowing_guarantees_a_shared_fingerprint_for_long_common_runs():
    common = PASSAGE.lower().split()[:12]
    assert winnow(OTHER.lower().split() + common) & winnow(common + ["and", "more", "unrelated", "words"])


def test_minhash_tracks_overlap_and_lsh_retrieves_near_duplicates():
    a = shingles(PASSAGE.lower().split())
    b = shingles((PASSAGE + " indeed").lower().split())
    c = shingles(OTHER.lower().split())
    assert jaccard_estimate(minhash(a), minhash(b)) > 0.7
    assert jaccard_estimate(minhash(a), minhash(c)) < 0.2
    lsh = LSH()
    lsh.add("a", minhash(a))
    assert lsh.query(minhash(b)) == {"a"} and not lsh.query(minhash(c))


def test_bm25_and_tfidf_rank_the_related_document_first():
    docs = [OTHER.lower().split(), PASSAGE.lower().split()]
    assert BM25(docs).rank(["light", "energy"])[0][0] == 1
    assert tfidf_cosine(docs[1], docs[1]) == pytest.approx(1.0)
    assert tfidf_cosine(docs[0], docs[1]) < 0.3


def test_alignment_offsets_and_tolerance_of_small_edits():
    edited = PASSAGE.replace("later fuels", "then powers")
    q, s = tokens(edited), tokens(PASSAGE)
    passages = align(q, s)
    assert len(passages) == 1 and not passages[0].exact and passages[0].identity > 0.85


def test_exact_copy_is_located_and_attributed_to_its_source():
    text = f"{OTHER} {PASSAGE} {OTHER}"
    result = run(text)
    match = result["matches"][0]
    assert match["type"] == "unattributed-exact"
    assert text[match["start"] : match["end"]] == match["passage"]
    assert SOURCE.text[match["source_start"] : match["source_end"]] == match["source_passage"]
    assert match["source"]["url"] == "https://example.org"
    assert 30 < result["summary"]["textual_overlap_percent"] < 60


def test_classification_follows_attribution():
    assert types(f"“{PASSAGE}” (Rivera, 2020).") == ["direct-quotation"]
    assert types(f"“{PASSAGE}” is a fine sentence.") == ["uncited-quotation"]
    assert types(f"{PASSAGE[:-1]} (Rivera, 2020).") == ["exact-match-cited"]
    assert types(f"{PASSAGE[:-1]}, as Rivera explains.") == ["exact-match-cited"]


def test_reordered_sentence_is_only_a_paraphrase_candidate():
    text = (
        "Releasing oxygen as a by-product, the chloroplast splits water molecules while photosynthesis turns light "
        "energy into chemical energy for the organism's metabolism."
    )
    result = run(text)
    assert result["matches"] and result["matches"][0]["alignment"] in {"paraphrase", "near"}
    assert result["matches"][0]["type"] == "unattributed-close-paraphrase"


def test_exclusions_and_unrelated_text():
    assert run(OTHER)["matches"] == []
    assert run(f"“{PASSAGE}”", exclude_quotes=True)["matches"] == []
    assert run(f"Intro words here.\n\nReferences\n{PASSAGE}")["matches"] == []


def test_corpus_deduplicates_and_retrieves_candidates(tmp_path):
    corpus = Corpus(tmp_path / "c.sqlite")
    assert corpus.add(SOURCE) is True
    assert corpus.add(SOURCE) is False
    assert [s.key for s in corpus.candidates(PASSAGE)] == ["s1"]
    assert corpus.candidates('"); DROP TABLE documents; -- AND OR NOT *') == []
    assert Corpus(tmp_path / "c.sqlite").stats()["documents"] == 1  # migrations are idempotent


def test_check_reports_coverage_and_survives_a_failing_provider(monkeypatch):
    async def broken(_client, _query):
        raise httpx.ConnectError("offline")

    async def working(_client, _query):
        return [SOURCE]

    monkeypatch.setitem(providers.PROVIDERS, "wikipedia", broken)
    monkeypatch.setitem(providers.PROVIDERS, "openalex", working)
    result = asyncio.run(check(PASSAGE, Corpus(), live=True, provider_names=["wikipedia", "openalex", "not-a-provider"]))
    status = result["coverage"]["providers"]
    assert status["wikipedia"]["failed"] and status["openalex"]["results"] == 1
    assert "not-a-provider" not in status
    assert result["matches"][0]["discovery"] == "live source discovery"
    assert "not the whole web" in result["coverage"]["statement"]


def test_no_network_call_when_live_search_is_off(monkeypatch):
    async def forbidden(*_a, **_k):
        raise AssertionError("discovery must not run")

    monkeypatch.setattr(providers, "discover", forbidden)
    assert asyncio.run(check(PASSAGE, Corpus(), live=False))["coverage"]["providers"] == {}


def test_citation_in_an_earlier_sentence_does_not_attribute_a_copied_passage():
    copied = ("Plagiarism is the fraudulent representation of another person's language, thoughts, ideas, "
              "or expressions as one's own original work.")
    text = f"The tool helps (Smith, 2020). The draft has a mistake. {copied} My notes continue here."
    report = analyse(text, [(Source(key="u1", title="My source", text=copied), "user")])
    assert [m["type"] for m in report["matches"]] == ["unattributed-exact"]


def test_contact_address_is_sent_only_while_configured(monkeypatch):
    monkeypatch.delenv("CONTACT_URL", raising=False)
    assert "http" not in providers.user_agent()
    monkeypatch.setenv("CONTACT_URL", "https://example.org/project")
    assert "(+https://example.org/project)" in providers.user_agent()
    monkeypatch.setenv("CONTACT_URL", "bad\r\nX-Injected: 1")
    assert "Injected" not in providers.user_agent()
