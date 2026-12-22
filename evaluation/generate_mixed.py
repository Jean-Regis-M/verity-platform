"""Make AI-written and mixed-authorship passages with small models already on this machine.

    python evaluation/generate_mixed.py      # needs torch and transformers; downloads nothing

Categories: "ai" (written by the model from a title), "human edited with AI" (the model rewrites a human
paragraph) and "alternating" (human and model paragraphs in turn). "AI substantially revised by humans"
needs a person to do the revising, so it is not produced here. Small models are not the assistants people
use, so results say nothing about those.
"""

from __future__ import annotations

import json
import os
import random
from pathlib import Path

os.environ["HF_HUB_OFFLINE"] = "1"
import torch
from transformers import AutoModelForCausalLM, AutoTokenizer

ROOT = Path(__file__).resolve().parents[1]
CACHE = ROOT / "evaluation" / ".cache"
OUT = CACHE / "fulltext_mixed.jsonl"
MODELS = ("HuggingFaceTB/SmolLM2-360M-Instruct", "Qwen/Qwen2.5-0.5B-Instruct")
PER_MODEL, SEED = 20, 20261222
HUB = Path(os.environ.get("HF_HOME", Path.home() / ".cache" / "huggingface")) / "hub"


def sources() -> list[dict]:
    """One method, results or discussion paragraph pair from each of as many papers as needed."""
    out = []
    for path in sorted((CACHE / "fulltext").glob("PMC*.json")):
        d = json.loads(path.read_text(encoding="utf-8"))
        long = [(s["kind"], p) for s in d["sections"] if s["kind"] != "abstract" for p in s["text"].split("\n\n") if 90 <= len(p.split()) <= 260]
        if len(long) >= 2:
            out.append({"source": d["id"], "discipline": d["discipline"], "kind": long[0][0], "first": long[0][1], "second": long[1][1],
                        "abstract": d["sections"][0]["text"][:400]})
    random.Random(SEED).shuffle(out)
    return out


def main() -> None:
    torch.manual_seed(SEED)
    rows = sources()
    assert len(rows) >= PER_MODEL * len(MODELS), f"only {len(rows)} usable papers"
    with OUT.open("w", encoding="utf-8") as handle:
        for index, name in enumerate(MODELS):
            # load the snapshot directory itself: a cache made by another tool may lack the refs/main pointer
            folder = next((HUB / f"models--{name.replace('/', '--')}" / "snapshots").iterdir())
            tokenizer = AutoTokenizer.from_pretrained(folder)
            model = AutoModelForCausalLM.from_pretrained(folder, dtype=torch.float32).eval()

            def ask(prompt: str, tokenizer=tokenizer, model=model) -> str:
                chat = tokenizer.apply_chat_template([{"role": "user", "content": prompt}], tokenize=False, add_generation_prompt=True)
                inputs = tokenizer(chat, return_tensors="pt", add_special_tokens=False)
                with torch.no_grad():
                    output = model.generate(**inputs, max_new_tokens=230, do_sample=True, temperature=0.7, top_p=0.9,
                                            repetition_penalty=1.1, pad_token_id=tokenizer.eos_token_id)
                text = tokenizer.decode(output[0][inputs["input_ids"].shape[1]:], skip_special_tokens=True).strip()
                return text[: text.rfind(".") + 1] or text  # drop a sentence cut off by the length limit

            for number, row in enumerate(rows[index * PER_MODEL : (index + 1) * PER_MODEL]):
                written = ask(f"Write one paragraph of the {row['kind']} section of a research paper. Its abstract begins: {row['abstract']}")
                edited = ask(f"Improve the academic English of this paragraph. Keep all facts and numbers. Reply with the paragraph only.\n\n{row['first']}")
                base = {"source": row["source"], "discipline": row["discipline"], "section": row["kind"], "model": name}
                for category, text in (("entirely human", row["first"]), ("entirely AI", written), ("human edited with AI", edited),
                                       ("alternating", "\n\n".join((row["first"], written, row["second"], edited)))):
                    handle.write(json.dumps(base | {"category": category, "text": text}) + "\n")
                handle.flush()
                print(name.split("/")[-1], number + 1, len(written.split()), len(edited.split()), flush=True)
    print("done")


if __name__ == "__main__":
    main()
