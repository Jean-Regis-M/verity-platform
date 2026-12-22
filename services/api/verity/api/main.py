"""VERITY HTTP API. Submitted documents are processed in memory and never logged or stored."""

from __future__ import annotations

import asyncio
import logging
import os
import secrets
import time
import uuid
from collections import OrderedDict
from contextlib import asynccontextmanager
from pathlib import Path
from typing import Annotated, Literal

from fastapi import FastAPI, Header, HTTPException, Request
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse, Response
from pydantic import BaseModel, ConfigDict, Field, StringConstraints

from .. import __version__
from ..detection import ensemble
from ..intelligence import monitor, registry
from ..intelligence.readiness import readiness
from ..similarity import engine as similarity
from ..similarity import providers
from ..similarity.corpus import Corpus, Source
from ..writing import rules
from ..writing.analyze import findings, readability
from ..writing.humanize import rewrite
from ..writing.validate import validate
from .security import Guard

log = logging.getLogger("verity")
MAX_CHARS = 40_000
SEED_CORPUS = Path(os.getenv("CORPUS_SEED", Path(__file__).resolve().parents[4] / "data" / "corpus" / "seed.jsonl.gz"))

Text = Annotated[str, StringConstraints(min_length=1, max_length=MAX_CHARS)]
Short = Annotated[str, StringConstraints(max_length=300)]
Level = Literal["light", "moderate", "extensive"]
Goal = Literal["clarity", "fluency", "academic", "professional", "concise", "expand", "simplify",
               "readability", "paraphrase", "technical", "conversational"]


class Body(BaseModel):
    model_config = ConfigDict(extra="forbid")


class TextIn(Body):
    text: Text


class RewriteIn(TextIn):
    goal: Goal = "clarity"
    level: Level = "moderate"
    terminology: list[Short] = Field(default_factory=list, max_length=100)


class ValidateIn(Body):
    original: Text
    revised: Text
    terminology: list[Short] = Field(default_factory=list, max_length=100)


class DetectIn(TextIn):
    browser_scores: dict[Short, float] = Field(default_factory=dict, max_length=5)


class Reference(Body):
    title: Short = "Untitled reference"
    text: Text
    url: Short = ""
    author: Short = ""
    published: Short = ""


class SimilarityIn(TextIn):
    references: list[Reference] = Field(default_factory=list, max_length=10)
    live: bool = False
    providers: list[Short] | None = Field(default=None, max_length=10)
    exclude_quotes: bool = False
    exclude_bibliography: bool = True
    background: bool = False


class CompareIn(Body):
    document: Text
    reference: Text
    reference_title: Short = "Document B"


class IngestIn(Body):
    documents: list[Reference] = Field(min_length=1, max_length=20)
    collection: Short = "ingested"
    licence: Short


class Jobs:
    """Small in-memory job store. Results expire and are lost on restart, by design."""

    def __init__(self, capacity: int = 100, ttl: float = 900) -> None:
        self.capacity, self.ttl = capacity, ttl
        self._jobs: OrderedDict[str, dict] = OrderedDict()
        self._tasks: set[asyncio.Task] = set()

    def submit(self, coroutine) -> str:
        self._expire()
        if sum(j["status"] == "running" for j in self._jobs.values()) >= 4:
            coroutine.close()
            raise HTTPException(503, "The server is busy. Try again shortly.")
        job_id = uuid.uuid4().hex  # unguessable: it is the only key to the result
        self._jobs[job_id] = {"status": "running", "created": time.monotonic()}

        async def run():
            try:
                self._jobs[job_id].update(status="done", result=await coroutine)
            except Exception:
                log.exception("job failed")
                self._jobs[job_id].update(status="failed", error="The analysis failed.")

        task = asyncio.create_task(run())
        self._tasks.add(task)
        task.add_done_callback(self._tasks.discard)
        return job_id

    def _expire(self) -> None:
        now = time.monotonic()
        for key in [k for k, j in self._jobs.items() if now - j["created"] > self.ttl]:
            del self._jobs[key]
        while len(self._jobs) >= self.capacity:
            self._jobs.popitem(last=False)

    def get(self, job_id: str) -> dict | None:
        self._expire()
        job = self._jobs.get(job_id)
        return None if job is None else {k: v for k, v in job.items() if k != "created"}


def build_corpus() -> Corpus:
    corpus = Corpus(os.getenv("CORPUS_PATH", ":memory:"))
    if SEED_CORPUS.exists():
        added = corpus.load_jsonl(SEED_CORPUS)
        log.info("loaded %s seed documents", added)
    else:
        log.warning("seed corpus not found")
    return corpus


@asynccontextmanager
async def lifespan(app: FastAPI):
    app.state.corpus = build_corpus()
    app.state.jobs = Jobs()
    app.state.model = ensemble.load_model()
    yield


app = FastAPI(
    title="VERITY API",
    version=__version__,
    description="Writing intelligence, originality and AI-text analysis. Documents are not stored.",
    lifespan=lifespan,
    redoc_url=None,
)

_origins = [o.strip() for o in os.getenv(
    "ALLOWED_ORIGINS",
    "http://localhost:5173,http://localhost:4173,https://jean-regis-m.github.io",
).split(",") if o.strip()]
app.add_middleware(Guard)
# added last so it is outermost: error responses still carry CORS headers
app.add_middleware(CORSMiddleware, allow_origins=_origins, allow_methods=["GET", "POST"],
                   allow_headers=["Content-Type"], max_age=600)


@app.exception_handler(RequestValidationError)
async def invalid_request(_request: Request, error: RequestValidationError):
    # never echo submitted text back in errors
    return JSONResponse(status_code=422, content={"detail": [
        {"field": ".".join(str(p) for p in e["loc"][1:]), "message": e["msg"]} for e in error.errors()
    ]})


def _require_text(text: str) -> None:
    if not text.strip():
        raise HTTPException(422, "Text is empty.")


@app.get("/")
def root():
    return {"name": "VERITY API", "docs": "/docs", "health": "/health"}


@app.get("/health")
def health(request: Request):
    stats = request.app.state.corpus.stats()
    return {"status": "ok", "corpus_documents": stats["documents"],
            "detector_model": request.app.state.model.get("version", "none")}


@app.get("/version")
def version(request: Request):
    return {"version": __version__, "commit": os.getenv("RENDER_GIT_COMMIT", "local")[:7],
            "detector_model": request.app.state.model.get("version", "none"),
            "providers": providers.available()}


@app.get("/favicon.ico", include_in_schema=False)
def favicon():
    return Response(status_code=204)


@app.post("/v1/grammar/check")
def grammar_check(body: TextIn):
    """Server-side mechanics check. The web app also runs Harper locally in the browser."""
    _require_text(body.text)
    edits, _ = rules.propose(body.text, goal="technical", level="light")
    return {"suggestions": [e.as_dict() for e in edits], "engine": "verity-mechanics"}


@app.post("/v1/writing/analyze")
def writing_analyze(body: TextIn):
    _require_text(body.text)
    return {"readability": readability(body.text), "findings": findings(body.text)}


@app.post("/v1/rewrite")
def rewrite_text(body: RewriteIn):
    _require_text(body.text)
    return rewrite(body.text, goal=body.goal, level=body.level, terminology=body.terminology)


@app.post("/v1/writing/validate")
def validate_revision(body: ValidateIn):
    return validate(body.original, body.revised, body.terminology)


@app.post("/v1/ai-detection/check")
def detect(body: DetectIn, request: Request):
    _require_text(body.text)
    result = ensemble.analyse(body.text, body.browser_scores, request.app.state.model)
    # no method for naming the generator has been validated, so none is named
    result["attribution"] = {"status": "not-established", "statement": registry.UNKNOWN_ATTRIBUTION}
    result["readiness"] = readiness()
    return result


@app.get("/v1/intelligence")
def intelligence():
    """Read-only. Review decisions are made with the monitor's command line, never over HTTP."""
    state = monitor.load_state()
    items = sorted(state["items"].values(), key=lambda i: i["retrieved_at"], reverse=True)
    return {
        "registry": [e.model_dump() for e in registry.load()],
        "updates": items[:200],
        "sources": [{"name": name, **health} for name, health in sorted(state["sources"].items())],
        "metrics": monitor.metrics(state),
        "readiness": readiness(),
    }


@app.post("/v1/similarity/check")
async def similarity_check(body: SimilarityIn, request: Request):
    _require_text(body.text)
    references = [
        Source(key=f"user:{i}", title=r.title, text=r.text, url=r.url, author=r.author,
               published=r.published, collection="your references")
        for i, r in enumerate(body.references)
    ]

    async def work():
        return await similarity.check(
            body.text, request.app.state.corpus, references=references, live=body.live,
            provider_names=body.providers, exclude_quotes=body.exclude_quotes,
            exclude_bibliography=body.exclude_bibliography,
        )

    if body.background:
        return JSONResponse(status_code=202, content={"job_id": request.app.state.jobs.submit(work())})
    return await work()


@app.post("/v1/documents/compare")
def compare_documents(body: CompareIn):
    source = Source(key="user:b", title=body.reference_title, text=body.reference, collection="your document")
    return similarity.analyse(body.document, [(source, "document comparison")], exclude_bibliography=False)


@app.get("/v1/corpus")
def corpus_stats(request: Request):
    return request.app.state.corpus.stats()


@app.post("/v1/corpus/ingest", status_code=201)
def ingest(body: IngestIn, request: Request, authorization: Annotated[str, Header()] = ""):
    token = os.getenv("ADMIN_TOKEN", "")
    if not token:
        raise HTTPException(403, "Ingestion is disabled on this deployment.")
    if not secrets.compare_digest(authorization.encode(), f"Bearer {token}".encode()):
        raise HTTPException(401, "Invalid credentials.")
    today = time.strftime("%Y-%m-%d", time.gmtime())
    added = 0
    for i, doc in enumerate(body.documents):
        added += request.app.state.corpus.add(Source(
            key=doc.url or f"{body.collection}:{uuid.uuid4().hex}:{i}", title=doc.title, text=doc.text,
            url=doc.url, author=doc.author, published=doc.published, collection=body.collection,
            licence=body.licence, retrieved_at=today,
        ))
    return {"added": added, "skipped": len(body.documents) - added}


@app.get("/v1/jobs/{job_id}")
def job(job_id: str, request: Request):
    found = request.app.state.jobs.get(job_id)
    if found is None:
        raise HTTPException(404, "Job not found or expired.")
    return found
