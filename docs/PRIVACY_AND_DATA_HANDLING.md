# Privacy and data handling

The user-facing summary is [PRIVACY.md](../PRIVACY.md). This page is for operators.

## Server

- Request bodies are handled in memory. The provided container runs uvicorn with `--no-access-log`.
- Validation errors report the field and reason, never the submitted value (`api/main.py`).
- The only persistent data is the reference corpus. User documents are never added to it;
  `POST /v1/corpus/ingest` needs `ADMIN_TOKEN` and records a licence and collection.
- The job store is in memory: at most 100 entries, 15-minute lifetime.
- The rate limiter keeps client IP addresses in memory for one minute.

## Browser storage

Keys begin `verity.`: current draft, up to 30 saved versions, settings, writing profile.
Anyone with access to the browser profile can read them. On shared computers, delete history
in **History** and the profile in **Writing Profile**, or clear site data.

## Private networks

`docker compose up --build` runs the whole product on your own machine or network. Leave
**Search public sources** off so that nothing leaves. The optional in-browser models are
fetched from huggingface.co and jsDelivr; an air-gapped network would need to mirror them
(not automated here). Grammar checking and all server features work without them.

A public URL does not get around a corporate, university or government firewall, and VERITY
does not try to.

## Feedback

There is no feedback collection. "Report a wrong result" opens a blank GitHub issue form that
contains none of your text; anything you type there is public.
