# Architecture

```mermaid
flowchart LR
  subgraph Device["User's device (trusted by the user)"]
    UI[React app<br/>editor and workspaces]
    Harper[Harper WASM worker<br/>grammar]
    Models[Transformers.js worker<br/>distilgpt2, MiniLM, SmolLM2]
    Store[(localStorage<br/>draft, history, profile)]
    UI <--> Harper
    UI <--> Models
    UI <--> Store
  end

  subgraph Server["VERITY API (operator's trust)"]
    Guard[Guard: size limit,<br/>rate limit, headers, CORS]
    Writing[writing/<br/>rules, protection, validation]
    Detect[detection/<br/>stylometry + experimental ensemble]
    Sim[similarity/<br/>retrieval, alignment, classification]
    Corpus[(SQLite FTS5 +<br/>fingerprints)]
    Guard --> Writing
    Guard --> Detect
    Guard --> Sim
    Sim <--> Corpus
  end

  subgraph External["Third parties (untrusted content)"]
    APIs[Wikipedia, OpenAlex,<br/>Crossref, arXiv]
    CDN[Hugging Face, jsDelivr<br/>model and runtime files]
  end

  UI -- "HTTPS: text to analyse" --> Guard
  Sim -- "short query phrases (optional)" --> APIs
  APIs -- "source text, treated as data only" --> Sim
  CDN -- "weights and WASM" --> Models
```

## Why heavy models run in the browser

A free server tier has about 512 MB of memory, not enough to hold a language model next to
the API. Running models on the user's device keeps hosting at zero cost and keeps that
processing private. The trade-off: the first use downloads tens to hundreds of megabytes and
speed depends on the device. Every server feature works without the models.

## Modules

| Path | Responsibility |
|---|---|
| `apps/web` | React 19, TypeScript, Vite, Tailwind, Tiptap |
| `services/api/verity/writing` | protected spans, deterministic edit rules, rewrite, meaning checks |
| `services/api/verity/similarity` | winnowing, MinHash/LSH, BM25, TF-IDF, seed-and-extend alignment, providers |
| `services/api/verity/detection` | stylometric features, detector providers, ensemble |
| `services/api/verity/api` | HTTP endpoints, limits, job store |
| `evaluation` | corpus build, detector training, engine benchmarks, promotion gate |
| `data` | seed corpus and measured benchmark results |

The API keeps no state apart from the corpus, which is rebuilt from `data/corpus` at image
build time, so an instance can be replaced at any time.

## API

`GET /health`, `GET /version`, `POST /v1/grammar/check`, `/v1/writing/analyze`,
`/v1/writing/validate`, `/v1/rewrite`, `/v1/ai-detection/check`, `/v1/similarity/check`,
`/v1/documents/compare`, `/v1/corpus/ingest`, `GET /v1/corpus`, `GET /v1/jobs/{job_id}`.
The interactive schema is served at `/docs`.

## Offsets

The server reports character offsets in Unicode code points; the web client converts them to
JavaScript UTF-16 offsets before highlighting.
