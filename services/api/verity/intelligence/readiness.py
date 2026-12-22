"""Whether detector output may be read as a likelihood for academic writing.

The answer comes only from the pre-registered validation (docs/validation). With no result
file, or one that does not match the deployed model, the stage is A.
"""

from __future__ import annotations

import json
from pathlib import Path

from ..detection.ensemble import MODEL_PATH

RESULTS = Path(__file__).resolve().parents[4] / "data" / "benchmarks" / "academic_validation.json"


def readiness(results: Path = RESULTS, model: Path = MODEL_PATH) -> dict:
    stage, failed, checked_at = "A", [], ""
    if results.exists() and model.exists():
        data = json.loads(results.read_text(encoding="utf-8"))
        # line endings differ between checkouts, so compare the parsed model
        same = json.loads(model.read_text(encoding="utf-8"))["version"] == data.get("model_version")
        if same:
            stage, checked_at = data.get("stage", "A"), data.get("generated_at", "")
            failed = sorted({c["id"] for conf in data.get("configurations", {}).values()
                             for c in conf.get("criteria", []) if not c["passed"]})
    calibrated = stage in ("C", "D")
    return {
        "stage": stage,
        "calibrated_for_academic_writing": calibrated,
        "failed_criteria": failed,
        "checked_at": checked_at,
        "statement": "Validated for academic writing." if calibrated else
                     "Experimental: not calibrated for academic writing. No probability of AI use is given.",
        "protocol": "docs/validation/MODEL_VALIDATION_PROTOCOL.md",
    }
