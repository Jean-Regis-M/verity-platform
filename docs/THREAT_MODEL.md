# Threat model

## Assets
Users' unpublished documents; integrity of reports; service availability; operator secrets.

## Boundaries
Browser ↔ API (untrusted input), API ↔ public source APIs (untrusted content),
browser ↔ model/runtime CDNs (supply chain), repository ↔ CI.

| Threat | Mitigation | Remaining risk |
|---|---|---|
| Oversized or malformed input | 600 kB body cap, 40,000 characters, strict schemas | CPU-heavy inputs within the limit can slow a small instance |
| Flooding / abuse of source APIs | Per-client rate limit; similarity costs 4; 4 background jobs max | In-memory, per instance; distributed abuse needs an edge service |
| Spoofed client address | Proxy headers trusted only when configured | Misconfiguration collapses or bypasses limits |
| SSRF | Outbound requests go only to fixed API hosts; no user URL is fetched | — |
| Injection through source text | Sources are aligned as data, never executed or interpreted | A source can contain misleading text that is shown to the user |
| XSS | React escaping; imported HTML passes through the editor schema; CSP meta tag | CSP needs `wasm-unsafe-eval`, `blob:` and jsDelivr for the ML runtime |
| Malicious uploads | Parsed client-side only (mammoth, pdf.js), 5 MB cap; never sent as files | Parser vulnerabilities; keep dependencies updated |
| Document leakage via logs | No body logging, access log off, errors do not echo input | Hosting provider network logs |
| Guessing job ids | 128-bit random ids, 15-minute expiry | Anyone holding the id can read the result |
| Corpus poisoning | Ingestion disabled unless `ADMIN_TOKEN` is set; constant-time compare | A leaked token |
| Dependency or model supply chain | Lockfile, Dependabot, npm audit and pip-audit in CI | Models are fetched by name, not pinned to a revision hash |
| Misuse of detector scores against people | Limitations, uncertainty, "insufficient/mixed" outcomes; "elevated" needs at least two detectors | Users may still over-read a number |

## Not done
No penetration test and no dynamic (DAST) scan has been performed: the HawkScan CLI and
credentials were not available on the build machine. There is no authentication, because there
are no accounts or stored user data.
