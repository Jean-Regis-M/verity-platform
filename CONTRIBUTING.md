# Contributing

## Set up

```bash
python -m venv .venv && . .venv/bin/activate     # Windows: .venv\Scripts\activate
pip install -r services/api/requirements.txt pytest ruff
cd apps/web && npm ci
```

## Run

```bash
PYTHONPATH=services/api uvicorn verity.api.main:app --reload --port 8000
cd apps/web && npm run dev
```

## Before a pull request

```bash
ruff check . && pytest -q
cd apps/web && npm test && npm run build && npm run e2e
```

`npm run e2e` downloads nothing by itself: run `npx playwright install chromium`
once, or set `E2E_CHANNEL=chrome` to use an installed Chrome.

## Rules that matter here

- Never add a feature that helps disguise copied text or evade a detector.
- Never publish a metric that a script in `evaluation/` did not produce.
- A rewrite rule must not change numbers, names, citations, quotations or negation. Add a test.
- Do not log, store or commit anyone's document text.
- Check the licence of any new dependency, model or dataset and record it in `docs/LICENSING.md`.
