# Humanization engine

"Humanize" here means **making prose read well**: clearer, less formulaic, better punctuated.
It does not mean hiding authorship. Nothing in VERITY is tuned against any AI detector, and no
result promises that text will pass one.

## Pipeline

1. **Protect** (`writing/protect.py`): code, maths, URLs, DOIs, e-mail addresses, citations,
   quotations, headings, tables and reference lists are marked read-only.
2. **Diagnose and propose** (`writing/rules.py`): deterministic rules produce edits, each with
   the passage, the problem, the suggestion and a plain explanation.
3. **Validate each edit** (`writing/validate.py`): the edited sentence window is compared with
   the original. An edit that fails is withheld and listed.
4. **Review**: accept, reject or edit each change, with side-by-side view and undo.
5. **Validate the whole revision** again, including your manual edits.
6. **Apply and export**: changes go into the editor document, keeping headings, lists and tables.

## Rule families

Mechanics, dashes, semicolons, long sentences, empty openers, repeated transitions, wordiness,
inflated vocabulary, intensifiers, informal wording and contractions.

Dashes are decided from context (keep, comma, parentheses, colon or full stop). There is no
global find-and-replace.

## Optional neural rewrite

SmolLM2-360M-Instruct can rewrite sentences in your browser. It is a small model and can be
wrong or drop detail, so its output goes through the same validation and is never applied
automatically.

## Limits

Rules are English-only and conservative: well-written text may get no suggestions. They do not
restructure paragraphs or argue better for you. "Expand" does not invent content; it tells you
that new material has to come from you.
