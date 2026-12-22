# Release readiness, 22 December 2026

Test counts and each check: [TEST_EXECUTION_LEDGER.md](TEST_EXECUTION_LEDGER.md). There is no overall pass percentage for release: each function is decided on its own.

## Decision

| Function | Decision |
|---|---|
| Grammar, style, editing, document reading | Released. Passed its checks on generated files; real PDF layouts vary. |
| Citation and LaTeX integrity checks | Released as an aid. |
| Similarity search | Released as a search of what it can reach, for copied and lightly altered text. **It does not find restated ideas.** |
| Revision verification | Released. A verdict describes the listed checks, not whether the paper is correct. |
| Meaning preservation | Released with a warning. Word-level checks cannot prove meaning held; the server misses swapped roles, methods and populations. |
| AI-writing signal | **Experimental only.** Failed academic calibration. No calibrated likelihood or AI percentage is released. |
| Claim of production-grade academic-integrity platform | **Not approved.** |

## Release blockers for that claim

1. The detector failed five of seven criteria.
2. No academic data beyond research abstracts; none with mixed or AI-assisted authorship.
3. No dynamic security scan (no StackHawk API key).
4. No screen-reader or contrast audit, no code-coverage figure, no load test of the deployed host.
5. One unexplained dropped connection under local load.

## Security and privacy

No accounts, so no cross-user data exists on the server; documents are processed in memory and not logged; saved versions stay in the user's browser. Dependency audits found no known vulnerabilities. This is not a penetration test.
