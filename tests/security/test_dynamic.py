"""Hostile requests against a real local server. Synthetic data only; never point this at production."""

import os
import socket
import subprocess
import sys
import time
from pathlib import Path

import httpx
import pytest

ROOT = Path(__file__).resolve().parents[2]
CANARY = "ZZ-CANARY-7731 synthetic private sentence."
TOKEN = "local-test-token"


@pytest.fixture(scope="module")
def server(tmp_path_factory):
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        port = s.getsockname()[1]
    log = tmp_path_factory.mktemp("security") / "server.log"
    env = {**os.environ, "PYTHONPATH": str(ROOT / "services" / "api"), "ADMIN_TOKEN": TOKEN, "RATE_LIMIT_PER_MINUTE": "1000"}
    with log.open("w") as out:
        process = subprocess.Popen([sys.executable, "-m", "uvicorn", "verity.api.main:app", "--port", str(port)],  # noqa: S603
                                   env=env, stdout=out, stderr=subprocess.STDOUT)
        url = f"http://127.0.0.1:{port}"
        try:
            for _ in range(120):
                try:
                    httpx.get(f"{url}/health", timeout=1)
                    break
                except httpx.HTTPError:
                    time.sleep(0.5)
            yield httpx.Client(base_url=url, timeout=60), log
        finally:
            process.terminate()
            process.wait(timeout=20)


def alive(client):
    return client.get("/health").status_code == 200


@pytest.mark.parametrize("body", [b"{", b"[]", b"null", b'{"text": 5}', b'{"text": "x", "extra": 1}', b"\xff\xfe\x00",
                                  b'{"text":' + b"[" * 100_000 + b"]" * 100_000 + b"}"])
def test_malformed_bodies_are_refused_without_crashing(server, body):
    client, _ = server
    response = client.post("/v1/writing/analyze", content=body, headers={"content-type": "application/json"})
    assert 400 <= response.status_code < 500
    assert "Traceback" not in response.text
    assert alive(client)


def test_size_limits(server):
    client, _ = server
    assert client.post("/v1/writing/analyze", json={"text": "a" * 40_001}).status_code == 422
    assert client.post("/v1/writing/analyze", content=b"x" * 700_000).status_code == 413
    chunked = client.post("/v1/writing/analyze", content=(b"x" * 100_000 for _ in range(8)))
    assert chunked.status_code == 413


@pytest.mark.parametrize("text", ["a" * 40_000, "(" * 40_000, "a. " * 13_000, "“" * 40_000, "[1," * 13_000, " ".join(["the"] * 10_000), "." * 39_999 + "x", "word " * 100 + "\n" * 39_000 + "x"],
                         ids=["long-word", "parentheses", "many-sentences", "quotes", "citations", "repeats", "dot-run", "blank-lines"])
def test_pathological_text_finishes_quickly(server, text):
    client, _ = server
    for path in ("/v1/writing/analyze", "/v1/rewrite", "/v1/ai-detection/check", "/v1/similarity/check"):
        started = time.monotonic()
        response = client.post(path, json={"text": text})
        assert response.status_code < 500, path
        assert time.monotonic() - started < 20, path
    assert alive(client)


def test_errors_and_logs_do_not_repeat_submitted_text(server):
    client, log = server
    response = client.post("/v1/writing/analyze", json={"text": CANARY, "extra": CANARY})
    assert response.status_code == 422
    assert "CANARY" not in response.text
    client.post("/v1/similarity/check", json={"text": CANARY * 3})
    assert "CANARY" not in log.read_text()


def test_ingestion_needs_the_token(server):
    client, _ = server
    body = {"licence": "test", "documents": [{"text": "synthetic"}]}
    assert client.post("/v1/corpus/ingest", json=body).status_code == 401
    assert client.post("/v1/corpus/ingest", json=body, headers={"authorization": "Bearer wrong"}).status_code == 401
    assert client.post("/v1/corpus/ingest", json=body, headers={"authorization": f"Bearer {TOKEN}"}).status_code == 201


def test_cross_origin_and_headers(server):
    client, _ = server
    hostile = client.options("/v1/writing/analyze", headers={"origin": "https://evil.example", "access-control-request-method": "POST"})
    assert "access-control-allow-origin" not in hostile.headers
    headers = client.get("/health").headers
    assert headers["x-content-type-options"] == "nosniff"
    assert headers["x-frame-options"] == "DENY"
    assert "default-src 'none'" in headers["content-security-policy"]


def test_unknown_paths_and_jobs(server):
    client, _ = server
    assert client.get("/v1/jobs/../../etc/passwd").status_code == 404
    assert client.get("/v1/jobs/0000").status_code == 404
    assert client.get("/.env").status_code == 404
    assert client.post("/v1/intelligence", json={}).status_code == 405


def test_search_terms_are_data_not_sql(server):
    client, _ = server
    before = client.get("/v1/corpus").json()["documents"]
    for payload in ("'; DROP TABLE documents; --", '" OR 1=1 --', "NEAR( AND * :"):
        assert client.post("/v1/similarity/check", json={"text": f"{payload} " * 30}).status_code == 200
    assert client.get("/v1/corpus").json()["documents"] == before


def test_a_request_cannot_ask_for_unbounded_edits(server):
    client, _ = server
    result = client.post("/v1/rewrite", json={"text": " ".join(["the"] * 10_000)}).json()
    assert len(result["edits"]) + result["withheld"] <= 1000
    assert any("smaller parts" in note for note in result["notes"])


def test_sql_probe_in_reference_metadata_changes_only_the_echoed_value(server):
    """A scanner flagged this as SQL injection; the values never reach a query."""
    client, _ = server
    text = "The rainfall sensor recorded readings in the garden bed during the season. " * 4

    def run(published):
        body = {"text": text, "references": [{"title": "t", "text": text, "published": published}]}
        return client.post("/v1/similarity/check", json=body).text.replace(published.strip(), "<value>")

    assert run("John Doe AND 1=1 --") == run("John Doe AND 1=2 --")
