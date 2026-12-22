import logging
import time

import pytest
from fastapi.testclient import TestClient

from verity.api import main
from verity.api.security import RateLimiter, client_key

ORIGIN = "https://jean-regis-m.github.io"
TEXT = "Furthermore, we utilize the data in order to learn. It is able to help."


@pytest.fixture
def client(monkeypatch):
    monkeypatch.setenv("RATE_LIMIT_PER_MINUTE", "1000")
    main.app.middleware_stack = None  # rebuild so each test has fresh limits
    with TestClient(main.app) as c:
        yield c


def test_health_version_and_security_headers(client):
    health = client.get("/health").json()
    assert health["status"] == "ok" and health["corpus_documents"] > 0
    response = client.get("/version")
    assert response.json()["version"]
    assert response.headers["x-content-type-options"] == "nosniff"
    assert "default-src 'none'" in response.headers["content-security-policy"]


def test_intelligence_is_read_only_and_detection_names_no_generator(client):
    data = client.get("/v1/intelligence").json()
    assert data["registry"] and data["sources"] and data["readiness"]["stage"] in "ABCD"
    assert client.post("/v1/intelligence", json={}).status_code == 405
    result = client.post("/v1/ai-detection/check", json={"text": TEXT}).json()
    assert result["attribution"]["status"] == "not-established"
    assert result["readiness"]["statement"]


def test_every_text_endpoint_works(client):
    assert client.post("/v1/grammar/check", json={"text": "a  b c"}).json()["suggestions"]
    assert client.post("/v1/writing/analyze", json={"text": TEXT}).json()["readability"]["words"] == 14
    assert "use the data to learn" in client.post("/v1/rewrite", json={"text": TEXT, "level": "extensive"}).json()["revised"]
    assert client.post("/v1/writing/validate", json={"original": "1 cat", "revised": "2 cats"}).json()["verdict"] == "fail"
    assert client.post("/v1/ai-detection/check", json={"text": TEXT}).json()["assessment"]["label"] == "insufficient"
    compared = client.post("/v1/documents/compare", json={"document": TEXT * 2, "reference": TEXT}).json()
    assert compared["matches"]


def test_similarity_sync_and_background_job(client):
    reference = "The committee met on Tuesday to decide whether the old library building should be restored or replaced."
    body = {"text": reference, "references": [{"title": "Minutes", "text": reference}]}
    assert client.post("/v1/similarity/check", json=body).json()["matches"][0]["source"]["title"] == "Minutes"
    job = client.post("/v1/similarity/check", json={**body, "background": True})
    assert job.status_code == 202
    for _ in range(100):
        state = client.get(f"/v1/jobs/{job.json()['job_id']}").json()
        if state["status"] != "running":
            break
        time.sleep(0.05)
    assert state["status"] == "done" and state["result"]["matches"]
    assert client.get("/v1/jobs/unknown").status_code == 404


@pytest.mark.parametrize("body", [{}, {"text": ""}, {"text": "   "}, {"text": "x" * 40_001}, {"text": 5}, {"text": "ok", "extra": 1}])
def test_malformed_input_is_rejected_without_echoing_it(client, body):
    response = client.post("/v1/rewrite", json=body)
    assert response.status_code == 422
    assert "xxxxxxxx" not in response.text


def test_oversized_body_is_refused(client):
    assert client.post("/v1/rewrite", content=b"x" * 700_000).status_code == 413


def test_long_allowed_input_completes(client):
    text = ("The survey team walked every street and wrote down what it saw there. " * 500)[:39_000]
    assert client.post("/v1/rewrite", json={"text": text}).status_code == 200


def test_cors_allows_only_listed_origins(client):
    good = client.options("/v1/rewrite", headers={"Origin": ORIGIN, "Access-Control-Request-Method": "POST"})
    assert good.headers["access-control-allow-origin"] == ORIGIN
    bad = client.options("/v1/rewrite", headers={"Origin": "https://evil.example", "Access-Control-Request-Method": "POST"})
    assert "access-control-allow-origin" not in bad.headers


def test_rate_limit_returns_429_with_cors(monkeypatch):
    monkeypatch.setenv("RATE_LIMIT_PER_MINUTE", "3")
    main.app.middleware_stack = None
    with TestClient(main.app) as c:
        codes = [c.post("/v1/writing/analyze", json={"text": "hello"}, headers={"Origin": ORIGIN}) for _ in range(4)]
    assert [r.status_code for r in codes] == [200, 200, 200, 429]
    assert codes[-1].headers["retry-after"] and codes[-1].headers["access-control-allow-origin"] == ORIGIN
    main.app.middleware_stack = None


def test_limiter_window_and_forwarded_header(monkeypatch):
    limiter = RateLimiter(2, window=10)
    assert limiter.allow("a", now=0) == 0 and limiter.allow("a", now=1) == 0
    assert limiter.allow("a", now=2) > 0 and limiter.allow("a", now=11) == 0
    scope = {"headers": [(b"x-forwarded-for", b"6.6.6.6, 1.2.3.4")], "client": ("10.0.0.1", 1)}
    assert client_key(scope) == "10.0.0.1"  # header ignored unless the proxy is trusted
    monkeypatch.setenv("TRUST_PROXY", "1")
    assert client_key(scope) == "1.2.3.4"  # the spoofable first hop is not used


def test_ingestion_is_disabled_by_default_and_needs_the_token(client, monkeypatch):
    body = {"licence": "CC0", "documents": [{"title": "t", "text": "a b c d e f g h i j"}]}
    monkeypatch.delenv("ADMIN_TOKEN", raising=False)
    assert client.post("/v1/corpus/ingest", json=body).status_code == 403
    monkeypatch.setenv("ADMIN_TOKEN", "test-only-token")
    assert client.post("/v1/corpus/ingest", json=body, headers={"Authorization": "Bearer wrong"}).status_code == 401
    ok = client.post("/v1/corpus/ingest", json=body, headers={"Authorization": "Bearer test-only-token"})
    assert ok.status_code == 201 and ok.json()["added"] == 1


def test_database_failure_is_a_clean_500(client, monkeypatch):
    def broken(*_a, **_k):
        raise RuntimeError("disk gone: secret path")

    monkeypatch.setattr(main.app.state.corpus, "candidates", broken)
    quiet = TestClient(main.app, raise_server_exceptions=False)
    quiet.app.state.corpus = main.app.state.corpus
    response = quiet.post("/v1/similarity/check", json={"text": "some words here"})
    assert response.status_code == 500 and "secret" not in response.text


def test_documents_are_never_logged(client, caplog):
    secret = "Zebracorn confidential manuscript sentence number one."
    with caplog.at_level(logging.DEBUG):
        client.post("/v1/similarity/check", json={"text": secret})
        client.post("/v1/rewrite", json={"text": secret})
    assert "Zebracorn" not in caplog.text
