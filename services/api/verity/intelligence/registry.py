"""The model registry: typed entries with their evidence, and the checks a candidate must pass."""

from __future__ import annotations

import json
from pathlib import Path
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field

DATA = Path(__file__).with_name("data")
REGISTRY_PATH = DATA / "registry.json"

# licences that permit commercial and academic use without extra terms
OPEN_LICENSES = {"mit", "apache-2.0", "bsd-2-clause", "bsd-3-clause", "cc-by-4.0", "cc0-1.0"}
UNKNOWN_ATTRIBUTION = "Generator identity could not be reliably established."


class Evidence(BaseModel):
    model_config = ConfigDict(extra="forbid")
    url: str = Field(pattern=r"^https://")
    retrieved_at: str
    note: str = ""


class Entry(BaseModel):
    """One registry record. A field that has not been established stays empty; it is never guessed."""

    model_config = ConfigDict(extra="forbid")
    key: str
    kind: Literal["model", "model-family", "agent-application", "inference-provider"]
    provider: str
    family: str
    model_id: str = ""
    public_name: str
    version: str = ""
    release_date: str = ""
    repository_created: str = ""
    architectures: list[str] = []
    modalities: list[str] = []
    documentation_url: str = ""
    model_card_url: str = ""
    license: str = ""
    inference_methods: list[str] = []
    limitations: list[str] = []
    evaluation_datasets: list[str] = []
    detection_evaluation: str = "not evaluated"
    category: Literal["verified", "research", "experimental", "unknown"]
    status: Literal["in-use", "registered", "rejected"] = "registered"
    revision: str = ""
    identifiers_observed: list[str] = []
    evidence: list[Evidence] = []
    last_verified: str = ""


def load(path: Path = REGISTRY_PATH) -> list[Entry]:
    if not path.exists():
        return []
    entries = [Entry.model_validate(e) for e in json.loads(path.read_text(encoding="utf-8"))]
    if len({e.key for e in entries}) != len(entries):
        raise ValueError("duplicate registry key")
    return entries


def save(entries: list[Entry], path: Path = REGISTRY_PATH) -> None:
    write_json(path, [e.model_dump() for e in sorted(entries, key=lambda e: (e.provider.lower(), e.key))])


def write_json(path: Path, value) -> None:
    """Replace the file in one step, so an interrupted run cannot leave half a file."""
    path.parent.mkdir(parents=True, exist_ok=True)
    temporary = path.with_suffix(".tmp")
    temporary.write_text(json.dumps(value, indent=1, ensure_ascii=False) + "\n", encoding="utf-8")
    temporary.replace(path)


def adoption_gates(meta: dict) -> list[dict]:
    """The automatable part of the adoption checklist. A pass is necessary, never sufficient."""

    def gate(name: str, ok: bool | None, detail: str) -> dict:
        return {"gate": name, "result": "not run" if ok is None else "pass" if ok else "fail", "detail": detail}

    return [
        gate("Repository", bool(meta.get("revision")), "Exists and has a revision that can be pinned" if meta.get("revision") else "No revision"),
        gate("Licence", meta.get("license") in OPEN_LICENSES, meta.get("license") or "Not declared"),
        gate("Access", not meta.get("gated"), "Gated: terms must be accepted by a person" if meta.get("gated") else "Public"),
        gate("Custom code", not meta.get("custom_code"), "Repository asks to run its own code" if meta.get("custom_code") else "None found"),
        gate("Weight format", bool(meta.get("safe_weights")),
             "Safetensors, ONNX or GGUF available" if meta.get("safe_weights") else "Only pickle weights, or none"),
        gate("Model card", bool(meta.get("has_card")), "Present" if meta.get("has_card") else "Missing"),
        gate("Dependencies and compatibility", None, "Needs a person to test"),
        gate("Academic-domain evaluation", None, "Needs evaluation data; see the validation protocol"),
        gate("Calibration", None, "Needs evaluation data"),
        gate("Cost and regression", None, "Needs a deployment trial"),
    ]
