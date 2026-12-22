# Licensing

VERITY's code is MIT (see `LICENSE`).

## Data in the repository
`data/corpus/seed.jsonl.gz` — text of 80 Wikipedia articles, **CC BY-SA 4.0**, by Wikipedia
contributors. Each record keeps its title and URL. `data/corpus/topics.json` lists the titles.

## Main dependencies
| Component | Licence |
|---|---|
| React, Tiptap, ProseMirror, Tailwind, Vite, docx, lucide | MIT / ISC |
| Harper.js, Transformers.js | Apache-2.0 |
| pdf.js | Apache-2.0 |
| mammoth, diff | BSD |
| Inter and Newsreader fonts | SIL OFL 1.1 |
| FastAPI, Pydantic | MIT |
| Uvicorn, httpx | BSD-3 |
| ONNX Runtime | MIT |

## Models (downloaded at run time, not redistributed here)
distilgpt2, all-MiniLM-L6-v2, SmolLM2-360M-Instruct — Apache-2.0.

## Evaluation datasets (downloaded by scripts, not committed)
HC3 — CC BY-SA 4.0. RAID — MIT. TOEFL-91 essays — from the authors' repository
`Weixin-Liang/ChatGPT-Detector-Bias`; used only to measure false positives.

`model.json` holds fitted weights and summary statistics derived from HC3 and RAID; no text.
If you redistribute it, keep the attribution to those datasets.

No source code was copied from the projects listed in [SOURCES.md](SOURCES.md).
