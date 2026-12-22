# Security assessment, 23 December 2026

Local testing with synthetic data. This is not a penetration test and no deployed system was scanned or attacked.

## Method

| Check | Tool | Scope |
|---|---|---|
| Static analysis | semgrep 1.190.0 (python, javascript, react, dockerfile rules), bandit 1.9.4, ruff with security rules | Git-tracked source; bandit on `services/api` and `evaluation` |
| Secrets | gitleaks | 12 commits of history |
| Dependencies | OSV API, `npm audit` | 48 installed Python and 362 npm packages |
| Hostile requests | `tests/security` (pytest) against a real local server | API |
| Dynamic scan | OWASP ZAP 2.17.1 with `evaluation/zap_plan.yaml`: OpenAPI import (15 URLs), spider (79 URLs), active and passive scan | Local API and local production build of the web app |

The app has no accounts, sessions or cookies, so authentication, session, role and CSRF testing do not apply. The one protected operation (source ingestion) is guarded by an admin token and is covered by a test.

## Results

| Check | Result |
|---|---|
| semgrep | 0 findings, 226 rules on 115 files |
| bandit | 0 high, 4 medium, 17 low |
| ruff | Clean |
| gitleaks | No leaks |
| OSV, npm audit | No known vulnerabilities |
| `tests/security` | Pass, including the two cases added for the findings below |
| ZAP | 1 high (false positive), 3 medium, 1 low, 3 informational |

The semgrep run scanned tracked files only, so files added in this change are covered by ruff and bandit until the first CI run.

## Findings

| Id | Finding | Severity | Component | Disposition |
|---|---|---|---|---|
| S1 | A 40,000-character request of one repeated word held `/v1/rewrite` for 18.6 s, which lets one client occupy a worker | Medium (availability) | `writing/rules.py`, `writing/humanize.py` | **Fixed.** Overlap check is no longer quadratic and at most 1000 edits are offered, with a note. Retest: about 2 s. |
| S2 | ZAP: SQL injection in `/v1/similarity/check`, parameter `references[].published` | Reported high | API | **False positive.** The two probe responses differ only where the submitted value is echoed; reference metadata never reaches a query. Regression test added. |
| S3 | No anti-clickjacking header and no `frame-ancestors` on the web app. A `<meta>` policy cannot set it | Medium | Static hosting | **Open.** Set `frame-ancestors 'none'` as a response header on a host that allows headers. Exposure: another site could frame the app and trick a user into deleting their locally saved versions. |
| S4 | CSP allows `style-src 'unsafe-inline'` | Medium | `apps/web/vite.config.ts` | **Accepted.** Inline style attributes are used by the interface; scripts are not affected. |
| S5 | No `X-Content-Type-Options` on the web files | Low | Static hosting (observed on the local preview server) | **Open**, same remedy as S3. The API sends it. Deployed headers were not checked. |
| S6 | bandit medium: XML parsing of arXiv replies (2), string-built SQL (1), one further parser or request warning | Medium (tool) | `intelligence/adapters.py`, `similarity/providers.py`, `similarity/corpus.py`, evaluation scripts | **Reviewed.** Replies with DOCTYPE or ENTITY are rejected before parsing; the SQL f-string inserts only `?` placeholders. |
| S8 | CodeQL high `py/polynomial-redos`: sentence splitting. 40,000 full stops took 153 s to split and 326 s in writing analysis | High (availability) | `text.py` | **Fixed**, retest under 0.5 s; test added. Live until this change is deployed. |
| S9 | CodeQL high `py/polynomial-redos`: list detection. 39,000 blank lines took 108 s | High (availability) | `writing/analyze.py` | **Fixed**, retest under 0.5 s; test added. Live until deployed. |
| S10 | CodeQL high `js/incomplete-sanitization` | Reported high | `apps/web/src/lib/latex.ts` | **False positive.** The line above rejects any text containing a backslash. Left open on GitHub. |
| S11 | Trivy configuration check failed the first CI run: web container did not state a non-root user | High (tool) | `infra/docker/Dockerfile.web` | **Fixed** in commit 301b12a; later runs pass. |
| S7 | ZAP informational: suspicious comment in the built bundle, user-agent fuzzing, single-page app notice | Info | Web and API | No action. |

## Severity policy

| Severity | CI | Release | Fix within |
|---|---|---|---|
| Critical, high | Fails the job | Blocks | Before merge |
| Medium | Reported | Needs a written disposition here | Next release |
| Low, informational | Reported | Does not block | When touched |

A finding is suppressed only in code, next to the line, with the reason. Scanner reports are kept as CI artifacts.

## Continuous integration

`.github/workflows/security.yml` runs on every push and pull request and weekly: gitleaks (redacted), bandit, semgrep, CodeQL, OSV-Scanner (report only), Trivy on configuration and the API image, `tests/security`, and a ZAP API scan of a local container. `pip-audit` and `npm audit` run in `ci.yml`.

**It has run on GitHub.** All six jobs passed on commit 3d67132 ([run](https://github.com/Jean-Regis-M/verity-platform/actions/runs/51176172599)); the first run, on 3eb6210, failed on S11. A passing CodeQL job does not mean no alerts: it reports them on the code scanning page, where S8 to S10 appeared.

## Limitations and next actions

- The ZAP spider does not execute JavaScript, so client-side routes and DOM-based script injection were not crawled. Next: an Ajax spider run.
- The active scan took about one minute on a small API; rate limiting was raised for it and is tested separately.
- StackHawk was not used: no API key.
- Infrastructure of the public hosts (GitHub Pages, Hugging Face, Render) was not assessed.
- Next: push this change, confirm CodeQL closes S8 and S9, and check code scanning after each push.
