# Model registry and monitoring

Run from `services/api`:

```bash
python -m verity.intelligence.monitor run --cadence weekly   # read sources, queue changes
python -m verity.intelligence.monitor list                   # what is waiting
python -m verity.intelligence.monitor approve <id> --by "Name" --note "why"
python -m verity.intelligence.monitor reject  <id> --by "Name"
```

`data/registry.json` holds approved entries and `data/state.json` the queue and source health. Commit both
after reviewing. `GET /v1/intelligence` serves them read-only. There is no approval over HTTP, and nothing
here can change the production detector (that is `evaluation/promote.py`).

A run contacts only the hosts listed in `sources.py`. `HF_TOKEN` is optional and is sent to huggingface.co only.

## Schedule

`.github/workflows/intelligence.yml` runs daily, weekly and monthly once it is on the default branch. It uploads
the report and queue as an artifact and commits nothing. To review a scheduled run, download `state.json` from
the artifact over `data/state.json`, then approve or reject.

## Checked and not checked (22 December 2026)

| Item | State |
|---|---|
| Live read of Hugging Face, OSV, arXiv and the documentation pages | Ran once: 50 of 50 sources succeeded |
| Retries, host list, review rules, failure isolation | Tested against a mock network |
| Scheduled workflow | Not yet run on GitHub |
| Docker image | Not rebuilt |
| Pinned in-browser model revisions | Files exist at those revisions; not loaded in a browser since pinning |
| Dynamic security scan (HawkScan) | Not run: no HawkScan install or API key on this machine |

"Verified" on a registry entry means the official page or repository was read. Model names are copied from those
pages by pattern, so the list can be incomplete. `Xenova/distilgpt2`, which the detector uses, declares no licence
in its repository and needs a person to confirm its terms.

## Not built

- Model-family attribution: no validated method, so every result says the generator could not be established.
- Inference adapters for commercial or hosted models: nothing here needs them, and documents are not sent out.
- Discipline-specific, language-specific and mixed-origin detection: no labelled data to validate them.
- Model training, shadow or canary deployment, and feedback-driven learning.
- Research-gap synthesis and new similarity algorithms or sources.
