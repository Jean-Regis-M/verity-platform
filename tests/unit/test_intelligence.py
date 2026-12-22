"""The monitor and registry, against a mock network. Live behaviour is a separate, manual run."""

import json

import httpx
import pytest

from verity.intelligence import adapters, monitor, readiness, registry, sources


def model(revision="abc", licence="mit", files=("README.md", "model.safetensors"), **extra):
    return {"id": "org/model", "sha": revision, "tags": [f"license:{licence}"], "siblings": [{"rfilename": f} for f in files],
            "config": {"architectures": ["X"]}, **extra}


def fetcher(handler, **kwargs):
    client = httpx.Client(transport=httpx.MockTransport(handler), follow_redirects=False)
    return adapters.Fetcher(client, min_interval=0, sleep=lambda _: None, **kwargs)


def entry(**over):
    base = {"key": "hf:org/model", "kind": "model", "provider": "Org", "family": "model", "model_id": "org/model",
            "public_name": "model", "category": "verified", "revision": "abc", "license": "mit"}
    return registry.Entry(**{**base, **over})


@pytest.mark.parametrize("url", ["http://huggingface.co/x", "https://evil.example/x", "https://huggingface.co.evil.example/",
                                 "https://user@127.0.0.1/", "https://huggingface.co:8443/x", "file:///etc/passwd"])
def test_only_listed_https_hosts_are_contacted(url):
    with pytest.raises(adapters.SourceError, match="refused"):
        fetcher(lambda _: pytest.fail("request was sent")).request(url)


def test_a_redirect_cannot_leave_the_host_list():
    moved = fetcher(lambda _: httpx.Response(302, headers={"location": "https://evil.example/steal"}))
    with pytest.raises(adapters.SourceError, match="refused"):
        moved.request("https://huggingface.co/api/models/a")


def test_retries_are_bounded_and_client_errors_are_not_retried():
    calls = []
    for status, expected in ((503, 3), (404, 1)):
        calls.clear()
        with pytest.raises(adapters.SourceError, match=str(status)):
            fetcher(lambda _, s=status: calls.append(1) or httpx.Response(s)).request("https://huggingface.co/api/x")
        assert len(calls) == expected


def test_the_hub_token_goes_nowhere_else(monkeypatch):
    monkeypatch.setenv("HF_TOKEN", "secret-token")
    seen = {}

    def handler(request):
        seen[request.url.host] = request.headers.get("authorization")
        return httpx.Response(200, json={})

    f = fetcher(handler)
    f.request("https://huggingface.co/api/x")
    f.request("https://api.osv.dev/v1/query", json={})
    assert seen == {"huggingface.co": "Bearer secret-token", "api.osv.dev": None}


def test_adoption_gates_block_risky_repositories_and_never_certify():
    risky = adapters.hf_model(fetcher(lambda _: httpx.Response(200, json=model(
        licence="other", files=("pytorch_model.bin", "modeling_x.py"), gated="manual"))), "org/model")
    results = {g["gate"]: g["result"] for g in registry.adoption_gates(risky)}
    assert [results[g] for g in ("Licence", "Access", "Custom code", "Weight format", "Model card")] == ["fail"] * 5
    assert results["Academic-domain evaluation"] == results["Calibration"] == "not run"


def test_a_change_is_queued_once_and_applied_only_on_approval():
    current = {"revision": "abc"}
    f = fetcher(lambda _: httpx.Response(200, json=model(current["revision"])))
    state, entries = monitor.empty_state(), [entry()]
    assert monitor.run("daily", state, entries, f, deps=[])["new_items"] == 0
    current["revision"] = "def"
    assert monitor.run("daily", state, entries, f, deps=[])["new_items"] == 1
    assert monitor.run("daily", state, entries, f, deps=[])["new_items"] == 0
    assert entries[0].revision == "abc", "a run must not change the registry"
    item = next(iter(state["items"]))
    with pytest.raises(ValueError, match="reviewer"):
        monitor.decide(state, entries, item, True, " ")
    approved = monitor.decide(state, entries, item, True, "Reviewer")
    assert approved[0].revision == "def" and approved[0].evidence
    with pytest.raises(ValueError, match="already approved"):
        monitor.decide(state, approved, item, False, "Reviewer")


def test_first_reading_is_a_baseline_and_rejection_registers_nothing():
    repos = ["org/model"]

    def handler(request):
        if request.url.params.get("author"):
            return httpx.Response(200, json=[{"id": r} for r in repos])
        return httpx.Response(200, json=model() | {"id": request.url.path.removeprefix("/api/models/")})

    state = monitor.empty_state()
    r = monitor.Run(state, [], fetcher(handler))
    r.organisation("org", "Org")
    assert not state["items"]
    repos.append("org/new")
    r.organisation("org", "Org")
    (item,) = state["items"]
    assert monitor.decide(state, [], item, False, "Reviewer") == []
    assert monitor.metrics(state)["rejected"] == 1


def test_a_failing_source_is_isolated_then_dead_lettered():
    def handler(request):
        if request.url.host == "api.osv.dev":
            return httpx.Response(200, json={"vulns": [{"id": "GHSA-1", "summary": "bad"}]})
        return httpx.Response(500)

    state, f = monitor.empty_state(), fetcher(handler, retries=0)
    for _ in range(monitor.DEAD_LETTER_AFTER):
        summary = monitor.run("daily", state, [entry()], f, deps=[("PyPI", "httpx", "0.1")])
        assert summary["succeeded"] == 1 and summary["failed"] == 1
    assert monitor.run("daily", state, [entry()], f, deps=[])["skipped_dead_letter"] == 1
    assert monitor.run("daily", state, [entry()], f, deps=[], retry_dead=True)["failed"] == 1
    assert monitor.metrics(state)["dead_letter_sources"] == 1
    assert [i["kind"] for i in state["items"].values()] == ["security-advisory"]


def test_the_report_escapes_text_from_outside():
    state = monitor.empty_state()
    monitor.Run(state, [], fetcher(lambda _: httpx.Response(200))).item(
        "publication", "[click](https://evil.example) <script>", "https://arxiv.org/abs/1", "1", {})
    text = monitor.report(state, [])
    assert "[click](" not in text and "<script>" not in text


def test_the_committed_registry_is_evidenced():
    entries = registry.load()
    assert entries
    for e in entries:
        if e.category == "verified":
            assert e.evidence and e.last_verified, e.key
    pinned = {e.model_id: e.revision for e in entries if e.status == "in-use"}
    assert pinned == sources.IN_USE


def test_the_browser_loads_the_registered_revisions():
    worker = (monitor.ROOT / "apps" / "web" / "src" / "lib" / "ml.worker.ts").read_text(encoding="utf-8")
    for model_id, revision in sources.IN_USE.items():
        assert f"'{model_id}': '{revision}'" in worker


def test_readiness_stays_experimental_without_a_matching_passing_result(tmp_path):
    deployed = tmp_path / "model.json"
    deployed.write_text(json.dumps({"version": "v2"}))
    results = tmp_path / "results.json"
    assert readiness.readiness(results, deployed)["stage"] == "A"
    results.write_text(json.dumps({"model_version": "v1", "stage": "C"}))
    assert not readiness.readiness(results, deployed)["calibrated_for_academic_writing"]
    results.write_text(json.dumps({"model_version": "v2", "stage": "C"}))
    assert readiness.readiness(results, deployed)["calibrated_for_academic_writing"]
