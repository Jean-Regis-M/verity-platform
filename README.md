![Verity: plagiarism checking, AI-content signals and writing tools that show their evidence](docs/screenshots/banner.png)

[![CI](https://github.com/Jean-Regis-M/verity-platform/actions/workflows/ci.yml/badge.svg)](https://github.com/Jean-Regis-M/verity-platform/actions/workflows/ci.yml)
[![Web deploy](https://github.com/Jean-Regis-M/verity-platform/actions/workflows/pages.yml/badge.svg)](https://github.com/Jean-Regis-M/verity-platform/actions/workflows/pages.yml)
[![Licence: MIT](https://img.shields.io/badge/licence-MIT-1c3f87)](LICENSE)

## Access

| | Link |
|---|---|
| **Use the app** | **https://jean-regis-m.github.io/verity-platform/** |
| Use it on Hugging Face | https://huggingface.co/spaces/regismukiza/verity |
| API reference | https://verity-api-jrm.onrender.com/docs |
| Source code | https://github.com/Jean-Regis-M/verity-platform |
| Report a problem | https://github.com/Jean-Regis-M/verity-platform/issues |

No account is needed. The API runs on a free server, so the first request after a quiet
period can take up to a minute.

> Verity is not Turnitin. It does not search the whole web, cannot prove who wrote a text,
> and has no feature for hiding copied material or evading detectors.

![Home page: type, paste or open a document and choose a check](docs/screenshots/landing.png)

## What it does

| Tool | What you get |
|---|---|
| **Plagiarism checker** | Exact, near and paraphrased overlap, classified by attribution, with the source passage and address; quote-and-cite actions |
| **AI-content detector** | **Experimental.** Up to three uncalibrated signals with their disagreement, including "mixed" and "not enough text" outcomes. It failed the academic-writing [validation](docs/validation/RELEASE_READINESS_REPORT.md) |
| **Grammar and style** | Grammar and spelling checked on your device, readability and style findings, version history |
| **Humanizer and paraphraser** | 11 objectives and 3 levels; accept, reject or edit each change; citations, quotations, numbers, names, code and links are protected |
| **Document comparison** | Shared passages and word differences between two texts |
| **Writing profile** | Optional, stored only in your browser |

Type, paste or open a Word, PDF, text or Markdown file on the home page or in the checking
tools. Plagiarism and AI-content results download as Word or web-page reports, or print to
PDF. Improved text can be copied with one button.

### Plagiarism checker

![Plagiarism results with the matched passage, its source and a downloadable report](docs/screenshots/originality.png)

### AI-content detector

![AI-content result with uncertainty, signals, report download and limitations](docs/screenshots/ai-analysis.png)

### Research paper analyzer and LaTeX workspace

- Upload a PDF, Word, text, Markdown, `.tex` with `.bib`, or a `.zip` of a LaTeX project (up to 20 MB). The file is read in your browser.
- AI-associated signals, similarity, writing, grammar and citation findings, **section by section**, each linked to its place in the document.
- A **contribution ledger** of the claims the authors announce, and checks for unsupported summary figures, strong wording and repeated sentences.
- **Revision with a preservation lock**: a change that would alter a number, citation, negation, degree of certainty, cause, scope, comparison or name is blocked. You accept or reject the rest.
- **LaTeX stays intact**: maths, citations, labels, references and commands are byte-identical after revision.
- Reports in PDF, Word, web page, JSON and CSV.
- **Revision verification**: save a version in your browser, upload the revision, and get a verdict (verified, partial, none, regression or inconclusive) with what was resolved, what is still open, and anything that was lost. Deleting text or rewording a matched passage without citing it does not earn a verified result.

The limits are listed in [docs/research/IMPLEMENTATION_TRACEABILITY.md](docs/research/IMPLEMENTATION_TRACEABILITY.md): the ledger does not understand a paper, LaTeX is not compiled, and scanned PDFs are not read.

![Research paper analyzer](docs/screenshots/paper-analyzer.png)
![Revision with the preservation lock](docs/screenshots/revision.png)
![LaTeX workspace](docs/screenshots/latex-workspace.png)
![Revision verification](docs/screenshots/revision-verification.png)

### Writing tools

![Humanizer showing the original beside the improved text](docs/screenshots/humanizer.png)

![Editor with on-device grammar checking](docs/screenshots/writing-workspace.png)

<img src="docs/screenshots/mobile.png" width="260" alt="The editor on a phone">

## Architecture

### System overview

```mermaid
flowchart TB
  subgraph Hosting["Static hosting"]
    Pages[GitHub Pages]
    Space[Hugging Face Space]
  end

  subgraph Browser["In the user's browser"]
    UI[React app]
    Harper[Harper worker<br/>grammar and spelling]
    ML[Transformers.js worker<br/>distilgpt2, MiniLM, SmolLM2]
    Local[(Local storage<br/>draft, history, profile)]
    Reports[Report and file builder<br/>DOCX, HTML, print]
    UI <--> Harper
    UI <--> ML
    UI <--> Local
    UI --> Reports
  end

  subgraph API["FastAPI service on Render"]
    Guard[Size limit, rate limit,<br/>security headers, CORS]
    Writing[writing<br/>rules, protection, validation]
    Detection[detection<br/>stylometry, experimental ensemble]
    Similarity[similarity<br/>retrieval, alignment, classification]
    DB[(SQLite full-text index<br/>and fingerprints)]
    Guard --> Writing
    Guard --> Detection
    Guard --> Similarity
    Similarity <--> DB
  end

  Sources[Wikipedia, OpenAlex,<br/>Crossref, arXiv]
  CDN[Hugging Face and jsDelivr<br/>model and runtime files]

  Pages --> UI
  Space --> UI
  UI -- HTTPS --> Guard
  Similarity -- "short query phrases, optional" --> Sources
  CDN --> ML
```

### How a plagiarism check works

```mermaid
sequenceDiagram
  actor You
  participant App as Browser app
  participant API as Verity API
  participant Index as Built-in index
  participant Web as Public sources
  You->>App: Paste or open a document
  App->>API: POST /v1/similarity/check
  API->>Index: Find candidate documents
  opt Public search switched on
    API->>Web: Short query phrases
    Web-->>API: Candidate source text, treated as data
  end
  API->>API: Align passages, then check quotes and citations
  API-->>App: Matches, sources and coverage statement
  App-->>You: Highlights and downloadable report
```

### How AI-content detection works

```mermaid
flowchart LR
  T[Your text] --> S[Writing-style statistics<br/>on the server]
  T -. optional, on your device .-> F[Fast-DetectGPT curvature]
  T -. optional, on your device .-> P[Language-model perplexity]
  S --> C[Score and combine]
  F --> C
  P --> C
  C --> R[Label, uncertainty,<br/>disagreement and limitations]
```

A single detector is never enough to label a text as elevated.

### Design decisions

| Decision | Reason | Trade-off |
|---|---|---|
| Language models run in the browser | A free server cannot hold them; that processing also stays private | First use downloads tens to hundreds of megabytes |
| Web app is static files | It can be hosted in several places at no cost | Each host is published separately |
| Server keeps no user documents | Less to protect, and nothing to train on | No server-side history |
| Index is rebuilt from `data/corpus` | Any instance can be replaced at any time | The built-in collection is small |
| Every rewrite is checked | Numbers, citations and names must survive | Some useful edits are withheld |

### Repository layout

| Path | Responsibility |
|---|---|
| `apps/web` | React, TypeScript, Vite, Tailwind, Tiptap; end-to-end tests |
| `services/api/verity/writing` | Protected spans, edit rules, meaning checks |
| `services/api/verity/similarity` | Winnowing, MinHash/LSH, BM25, TF-IDF, passage alignment, providers |
| `services/api/verity/detection` | Stylometric features and the ensemble |
| `services/api/verity/api` | HTTP endpoints and limits |
| `evaluation` | Corpus build, detector training, benchmarks, model promotion |
| `data` | Seed corpus and measured results |
| `infra` | Docker, Render and Hugging Face files |

More detail: [Architecture notes](docs/ARCHITECTURE.md), [Threat model](docs/THREAT_MODEL.md),
[Technical decisions](docs/TECHNICAL_DECISIONS.md).

## Measured, not claimed

Held-out test split of HC3 and a RAID sample (489 texts), 22 December 2026:

| | AUROC | False positives at "elevated" | AI texts labelled "elevated" |
|---|---|---|---|
| Three-signal ensemble | 0.927 | 0.0% of 145 human texts | 16.9% |

It is deliberately cautious, so **most AI text is not flagged**. This is not good enough to
judge a person. Results by detector, dataset, domain and for non-native writers, plus
similarity and rewrite tests, are in the [evaluation report](docs/EVALUATION_REPORT.md).

## Run it yourself

```bash
docker compose up --build        # http://localhost:8080
```

Or without Docker:

```bash
python -m venv .venv && . .venv/bin/activate     # Windows: .venv\Scripts\activate
pip install -r services/api/requirements.txt
PYTHONPATH=services/api uvicorn verity.api.main:app --port 8000
cd apps/web && npm ci && npm run dev             # http://localhost:5173
```

Server settings are listed in [.env.example](.env.example). `CONTACT_URL` is the contact
address sent to the source APIs; remove it to stop sending one.

The Hugging Face Space serves prebuilt files: run `sh infra/huggingface/static/build.sh`
and upload the contents of `apps/web/dist`.

## Test

```bash
ruff check . && pytest -q
cd apps/web && npm test && npm run build && npm run e2e
```

## Documentation

[Humanization](docs/HUMANIZATION_ENGINE.md) ·
[Paraphrasing](docs/PARAPHRASING_ENGINE.md) ·
[Originality](docs/ORIGINALITY_AND_PLAGIARISM.md) ·
[Semantic preservation](docs/SEMANTIC_PRESERVATION.md) ·
[Benchmarks](docs/EVALUATION_AND_BENCHMARKS.md) ·
[Data handling](docs/PRIVACY_AND_DATA_HANDLING.md) ·
[Privacy](PRIVACY.md) ·
[Security](SECURITY.md) ·
[Contributing](CONTRIBUTING.md) ·
[Research](docs/RESEARCH_REPORT.md) ·
[Reverse engineering](docs/REVERSE_ENGINEERING.md) ·
[Sources](docs/SOURCES.md) ·
[Licensing](docs/LICENSING.md) ·
[Milestones](docs/MILESTONES.md)

The papers behind these choices, and how deeply each was read, are in [docs/research/LITERATURE_REVIEW.md](docs/research/LITERATURE_REVIEW.md).

## Licence

[MIT](LICENSE). The seed corpus is Wikipedia text under CC BY-SA 4.0; see [Licensing](docs/LICENSING.md).
