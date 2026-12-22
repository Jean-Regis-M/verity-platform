"""Model registry: gate, promote and roll back detector calibrations.

    python evaluation/promote.py register     # record the current production model
    python evaluation/promote.py promote      # candidate -> production, only if it passes the gates
    python evaluation/promote.py rollback     # restore the previous production model

Produce a candidate with: python evaluation/train_detectors.py --candidate
"""

from __future__ import annotations

import hashlib
import json
import shutil
import sys
from datetime import UTC, datetime
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
PRODUCTION = ROOT / "services" / "api" / "verity" / "detection" / "model.json"
RESULTS = ROOT / "data" / "benchmarks" / "detection_results.json"
CANDIDATE = ROOT / "evaluation" / ".cache" / "candidate_model.json"
CANDIDATE_RESULTS = ROOT / "evaluation" / ".cache" / "candidate_results.json"
REGISTRY = ROOT / "models" / "registry.json"
ARCHIVE = ROOT / "models" / "archive"


def gates(production: dict, candidate: dict) -> list[str]:
    """Reasons a candidate must not be promoted. An empty list means it may be."""
    problems: list[str] = []
    old, new = production["test"]["ensemble"], candidate["test"]["ensemble"]
    if new["auroc"] < old["auroc"] - 0.005:
        problems.append(f"AUROC fell from {old['auroc']} to {new['auroc']}")
    if new["false_positive_rate@elevated"] > old["false_positive_rate@elevated"] + 0.005:
        problems.append("false positives rose")
    if (candidate["non_native_english_human_essays"]["ensemble"]["false_positive_rate@elevated"]
            > production["non_native_english_human_essays"]["ensemble"]["false_positive_rate@elevated"] + 0.02):
        problems.append("false positives on non-native English writing rose")
    for domain, metrics in candidate["test_by_domain"].items():
        before = production["test_by_domain"].get(domain, {})
        if "auroc" in metrics and "auroc" in before and metrics["auroc"] < before["auroc"] - 0.05:
            problems.append(f"AUROC fell by more than 0.05 in domain {domain}")
    return problems


def entry(model_path: Path, results_path: Path, status: str) -> dict:
    model = json.loads(model_path.read_text(encoding="utf-8"))
    results = json.loads(results_path.read_text(encoding="utf-8"))
    return {
        "identifier": "verity-detector-ensemble",
        "version": model["version"],
        "date": datetime.now(UTC).date().isoformat(),
        "training_datasets": model["datasets"],
        "evaluation_dataset": "held-out split of the same sources, plus TOEFL-91",
        "evaluation": results["test"]["ensemble"],
        "configuration": {k: v.get("version") for k, v in model["detectors"].items()},
        "checksum_sha256": hashlib.sha256(model_path.read_bytes()).hexdigest(),
        "status": status,
    }


def load_registry() -> list[dict]:
    return json.loads(REGISTRY.read_text(encoding="utf-8")) if REGISTRY.exists() else []


def save(registry: list[dict]) -> None:
    REGISTRY.write_text(json.dumps(registry, indent=1), encoding="utf-8")


def archive(checksum: str) -> None:
    ARCHIVE.mkdir(parents=True, exist_ok=True)
    shutil.copy(PRODUCTION, ARCHIVE / f"{checksum[:16]}.json")


def main(command: str) -> int:
    registry = load_registry()
    if command == "register":
        record = entry(PRODUCTION, RESULTS, "production")
        for old in registry:
            if old["status"] == "production":
                old["status"] = "retired"
        record["previous_production"] = registry[-1]["version"] if registry else None
        archive(record["checksum_sha256"])
        save([*registry, record])
        print("registered", record["version"])
    elif command == "promote":
        problems = gates(json.loads(RESULTS.read_text()), json.loads(CANDIDATE_RESULTS.read_text()))
        if problems:
            print("candidate rejected:", *problems, sep="\n  ")
            return 1
        shutil.copy(CANDIDATE, PRODUCTION)
        shutil.copy(CANDIDATE_RESULTS, RESULTS)
        return main("register")
    elif command == "rollback":
        retired = [r for r in registry if r["status"] == "retired"]
        if not retired:
            print("nothing to roll back to")
            return 1
        target = retired[-1]
        shutil.copy(ARCHIVE / f"{target['checksum_sha256'][:16]}.json", PRODUCTION)
        for record in registry:
            if record["status"] == "production":
                record["status"] = "rolled-back"
        target["status"] = "production"
        save(registry)
        print("rolled back to", target["version"])
    else:
        print(__doc__)
        return 2
    return 0


if __name__ == "__main__":
    raise SystemExit(main(sys.argv[1] if len(sys.argv) > 1 else ""))
