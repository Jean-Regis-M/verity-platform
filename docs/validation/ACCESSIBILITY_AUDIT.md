# Accessibility audit, 22 December 2026

Target: WCAG 2.2 AA. **Conformance is not claimed**: the screen-reader audit is incomplete.

## Environment

Windows 11 Pro (10.0.26200), Chrome 159, local production build, NVDA 2026.3.3 portable with the silent synthesiser.

## Automated browser checks (`apps/web/e2e/accessibility.spec.ts`)

| Check | Scope | Result |
|---|---|---|
| Text contrast | 16 routes, light and dark | Pass |
| One `h1` and one `main` | 16 routes | Pass |
| Reflow at 320 px | 16 routes | Pass after fix A1 |
| Visible focus and accessible name | 25 Tab stops per route | Pass |
| Text at 200% and reduced motion | Home and main routes | Pass after fix A2 |
| Page change announced (focus and title) | Navigation | Pass after fix A3 |

`qualification.spec.ts` also checks phone width, control names and keyboard operation. No rule engine such as axe was run, and the contrast check does not cover graphics or focus indicators.

## Screen reader

`apps/web/scripts/nvda-audit.mjs` drives the app by keyboard and reads NVDA's speech from its log. One partial run:

| Workflow | Result |
|---|---|
| Open the home page: page title, skip link, main navigation landmark, link names | Announced |
| Tab through the navigation | Announced |
| Reach the "Research paper analyzer" link | Announced with name and role |
| Activate it and hear the new page | Not heard; led to fix A3 |
| Upload, analysis progress and completion, expandable details, report download, settings, tables | **Not tested with NVDA** |

The run stopped there because another window took focus. NVDA reads whatever has focus, so the raw log held text from outside the app; the log and the result file were deleted, which is why this table is recorded from the console output. The script now stops without keeping speech if the test window loses focus, and needs an unattended computer. It sends keys through the browser, so it does not exercise NVDA's browse-mode commands, and nobody listened to the speech.

## Findings

| Id | Finding | WCAG | Status |
|---|---|---|---|
| A1 | The validation page scrolled sideways by 34 px at 320 px | 1.4.10 | Fixed, retested |
| A2 | The home page scrolled sideways by 15 px at 200% text | 1.4.4 | Fixed, retested |
| A3 | Moving between pages left focus and the window title unchanged, so a screen reader announced nothing | 2.4.2, 2.4.3 | Fixed; browser test added, not yet re-heard in NVDA |

## Not verified

Chart alternatives, live regions during long analyses, error announcements, modal behaviour, non-text contrast, target size, and use by a person who relies on a screen reader. Narrator, JAWS, VoiceOver and mobile readers were not used.

## Next actions

1. Run the NVDA script on an unattended computer and complete the untested workflows.
2. A manual pass in NVDA browse mode by someone listening.
3. Add an axe check to the browser tests (needs the `@axe-core/playwright` package).
