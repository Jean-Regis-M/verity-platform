# Security policy

## Reporting a vulnerability

Use GitHub's private reporting: **Security → Report a vulnerability** on this
repository. Please do not open a public issue for security problems, and do not
include real private documents in a report.

This is a volunteer project; no response time is guaranteed.

## Supported version

Only the latest commit on `main`.

## Summary of controls

Input size limits, per-client rate limiting, a fixed list of outbound hosts (no
user-supplied URL is fetched), strict CORS, security headers, a Content Security
Policy on the web build, no document logging or storage, and admin-token-gated
corpus ingestion that is disabled by default. Details and known gaps are in
[docs/THREAT_MODEL.md](docs/THREAT_MODEL.md).
