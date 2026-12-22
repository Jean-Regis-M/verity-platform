# Milestones

A milestone is listed as verified only with the check that was actually run (22 December 2026, Windows 11).

| Milestone | Evidence |
|---|---|
| MILESTONE: API AND ENGINES — VERIFIED | pytest: unit and integration tests pass; ruff clean |
| MILESTONE: WEB APPLICATION — VERIFIED | type check, unit tests, production build; 4 Playwright journeys in Chrome, including mobile width and server failure |
| MILESTONE: IN-BROWSER MODELS — VERIFIED | manual run in Chromium: three-signal AI analysis and neural rewrite with meaning similarity |
| MILESTONE: DETECTOR EVALUATION — VERIFIED | [evaluation report](EVALUATION_REPORT.md); results are modest and published as measured |
| MILESTONE: DEPENDENCY AND SECRET SCAN — VERIFIED | npm audit and pip-audit: no known vulnerabilities; gitleaks on staged files: none |

Not verified: Docker images (Docker was not running on the build machine; CI builds the API image),
dynamic security scan (HawkScan not available), and Hugging Face deployment (not performed).
