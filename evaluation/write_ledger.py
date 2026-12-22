"""Render data/validation/ledger.json as docs/validation/TEST_EXECUTION_LEDGER.md.

    python evaluation/write_ledger.py
"""

import json
from collections import Counter
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
ledger = json.loads((ROOT / "data" / "validation" / "ledger.json").read_text(encoding="utf-8"))
tests = ledger["tests"]
count = Counter(t["status"] for t in tests)
run = count["Passed"] + count["Failed"]

lines = [
    "# Test execution ledger",
    "",
    "Generated from `data/validation/ledger.json`; edit that file, not this one.",
    f"Run {ledger['run']}, software {ledger['software']}, detector {ledger['detector_model']}.",
    "",
    f"**Completion** {run} of {len(tests)} checks run ({run / len(tests):.0%}). "
    f"**Pass rate** {count['Passed']} of {run} run ({count['Passed'] / run:.0%}). "
    f"Blocked {count['Blocked']}, not tested {count['Not tested']}, not applicable {count['Not applicable']}; none of these counts as passed.",
]
for phase in ledger["phases"]:
    lines += ["", f"## Phase {phase['id']}: {phase['name']}", "",
              "| Id | Check | Input | Expected | Actual | Status | Correction and retest |", "|---|---|---|---|---|---|---|"]
    for t in (x for x in tests if x["phase"] == phase["id"]):
        fix = "; ".join(x for x in (t["correction"], t["retest"]) if x)
        lines.append("| " + " | ".join(str(v).replace("|", "/") for v in (
            t["id"], t["description"], t["input"], t["expected"], t["actual"], t["status"], fix)) + " |")
(ROOT / "docs" / "validation" / "TEST_EXECUTION_LEDGER.md").write_text("\n".join(lines) + "\n", encoding="utf-8")
print(dict(count))
