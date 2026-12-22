"""The writing-reconstruction pipeline: diagnose, propose edits, validate.

Each proposed edit is validated on its own, so an edit that would damage a
number, citation, name or negation is withheld instead of offered.
"""

from __future__ import annotations

from . import rules
from .analyze import findings, readability
from .validate import validate

EXPAND_NOTE = (
    "Expanding an explanation needs new content, which rules cannot supply without inventing it. "
    "Enable the in-browser neural rewriter for suggestions, and check every added claim."
)


# every offered edit is validated, so their number bounds the work one request can ask for
MAX_EDITS = 1000


def rewrite(text: str, *, goal: str = "clarity", level: str = "moderate",
            terminology: list[str] | None = None) -> dict:
    notes: list[str] = []
    if goal == "expand":
        notes.append(EXPAND_NOTE)
        goal = "fluency"
    edits, protected = rules.propose(text, goal=goal, level=level, terminology=terminology)

    if len(edits) > MAX_EDITS:
        notes.append(f"Only the first {MAX_EDITS} of {len(edits)} possible changes are offered. Rewrite the text in smaller parts for the rest.")
        edits = edits[:MAX_EDITS]

    safe, withheld = [], []
    for edit in edits:
        # validate the sentence-sized window around the edit, not the whole document
        left = max(0, edit.start - 200)
        right = min(len(text), edit.end + 200)
        before = text[left:right]
        after = text[left : edit.start] + edit.replacement + text[edit.end : right]
        failed = [c for c in validate(before, after, terminology)["checks"]
                  if c["status"] == "fail" and c["name"] in {"numbers", "citations", "quotations", "negation", "terminology", "links", "equations"}]
        (withheld if failed else safe).append(edit)

    revised = rules.apply(text, safe)
    if level == "extensive":
        notes.append(
            "The rule engine restructures punctuation, phrasing and long sentences. It does not reorder "
            "arguments; for deeper paraphrasing use the neural rewriter and review each sentence."
        )
    return {
        "original": text,
        "revised": revised,
        "edits": [e.as_dict() for e in safe],
        "withheld": len(withheld),
        "protected": [{"start": p.start, "end": p.end, "kind": p.kind} for p in protected],
        "validation": validate(text, revised, terminology),
        "readability": {"before": readability(text), "after": readability(revised)},
        "findings": findings(text),
        "notes": notes,
    }
