<img src="apps/web/public/logo.svg" width="72" alt="Verity logo">

# VERITY

**Write clearly. Attribute honestly. Read AI signals with care.**

[**Open the app**](https://jean-regis-m.github.io/verity-platform/) ·
[API docs](https://verity-api-jrm.onrender.com/docs) ·
[Methodology](docs/EVALUATION_REPORT.md) ·
[Privacy](PRIVACY.md)

VERITY is an open-source writing workspace: grammar and style, rewriting with meaning checks,
originality and similarity analysis with visible sources, and AI-text signals reported with
their uncertainty. No account, no analytics, and it runs at no hosting cost.

> VERITY is not Turnitin, does not search the whole web, cannot prove who wrote a text, and
> has no feature for hiding copied material or evading detectors.

![Writing workspace](docs/screenshots/writing-workspace.png)

**Also on Hugging Face:** https://huggingface.co/spaces/regismukiza/verity (rebuild with `infra/huggingface/static/build.sh`).

## What it does

Paste, type or open a document on the home page or in any tool. Plagiarism and AI-content results can be downloaded as Word, web page or PDF reports, and improved text has a copy button.

| Workspace | What you get |
|---|---|
| **Grammar and style** | Harper grammar checking on your device, readability, style findings, DOCX/PDF/TXT/Markdown import, DOCX/HTML/TXT/print export, version history |
| **Humanizer and paraphraser** | 11 objectives, 3 levels, per-change explanation with accept, reject and edit; protects citations, quotations, numbers, names, code and links |
| **Plagiarism and similarity** | Exact, near and paraphrased overlap, classified by attribution, with source passage, author, date and URL; quote-and-cite actions |
| **AI-text analysis** | Three signals, calibrated, with "mixed" and "not enough text" outcomes |
| **Document comparison** | Shared passages between two texts |
| **Writing profile** | Optional, stored only in your browser, deletable |

| Originality | Humanizer |
|---|---|
| ![Originality](docs/screenshots/originality.png) | ![Humanizer](docs/screenshots/humanizer.png) |

| AI-text analysis | Mobile |
|---|---|
| ![AI analysis](docs/screenshots/ai-analysis.png) | <img src="docs/screenshots/mobile.png" width="260" alt="Mobile layout"> |

## Measured, not claimed

Held-out test split of HC3 and a RAID sample (489 texts), 22 December 2026:

| | AUROC | False positives at "elevated" | AI texts labelled "elevated" |
|---|---|---|---|
| Three-signal ensemble | 0.927 | 0.0% of 145 human texts | 16.9% |

It is deliberately cautious, so **most AI text is not flagged**. This is not good enough to
judge a person. Results by detector, dataset, domain and for non-native writers, plus
similarity and rewrite tests, are in the [evaluation report](docs/EVALUATION_REPORT.md).

## Run it

```bash
docker compose up --build        # http://localhost:8080
```

or without Docker:

```bash
python -m venv .venv && . .venv/bin/activate     # Windows: .venv\Scripts\activate
pip install -r services/api/requirements.txt
PYTHONPATH=services/api uvicorn verity.api.main:app --port 8000
cd apps/web && npm ci && npm run dev             # http://localhost:5173
```

Server settings are listed in [.env.example](.env.example).

## How it is built

React, TypeScript, Vite and Tiptap in the browser, with Harper and Transformers.js running
models locally; a small FastAPI service for rewriting, detection and similarity, with SQLite.
See [Architecture](docs/ARCHITECTURE.md).

```
apps/web         interface and end-to-end tests
services/api     API and engines
evaluation       benchmarks, training, model promotion
data             seed corpus and measured results
infra            Docker, Render, Hugging Face
docs             design, research, security
```

## Test

```bash
ruff check . && pytest -q
cd apps/web && npm test && npm run build && npm run e2e
```

## Documentation

[Architecture](docs/ARCHITECTURE.md) ·
[Humanization](docs/HUMANIZATION_ENGINE.md) ·
[Paraphrasing](docs/PARAPHRASING_ENGINE.md) ·
[Originality](docs/ORIGINALITY_AND_PLAGIARISM.md) ·
[Semantic preservation](docs/SEMANTIC_PRESERVATION.md) ·
[Benchmarks](docs/EVALUATION_AND_BENCHMARKS.md) ·
[Data handling](docs/PRIVACY_AND_DATA_HANDLING.md) ·
[Threat model](docs/THREAT_MODEL.md) ·
[Decisions](docs/TECHNICAL_DECISIONS.md) ·
[Research](docs/RESEARCH_REPORT.md) ·
[Reverse engineering](docs/REVERSE_ENGINEERING.md) ·
[Sources](docs/SOURCES.md) ·
[Licensing](docs/LICENSING.md) ·
[Milestones](docs/MILESTONES.md)

## Licence

[MIT](LICENSE). The seed corpus is Wikipedia text under CC BY-SA 4.0; see [Licensing](docs/LICENSING.md).
