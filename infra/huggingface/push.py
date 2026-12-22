"""Assemble the files a Docker Space needs and upload them.  Usage: push.py <user>/<space>"""

import shutil
import sys
import tempfile
from pathlib import Path

from huggingface_hub import HfApi

ROOT = Path(__file__).resolve().parents[2]


def main(repo_id: str) -> None:
    with tempfile.TemporaryDirectory() as tmp:
        out = Path(tmp)
        ignore = shutil.ignore_patterns("__pycache__", "*.pyc")
        shutil.copytree(ROOT / "services" / "api", out / "services" / "api", ignore=ignore)
        shutil.copytree(ROOT / "data" / "corpus", out / "data" / "corpus")
        shutil.copy(ROOT / "infra" / "docker" / "Dockerfile.api", out / "Dockerfile")
        shutil.copy(ROOT / "infra" / "huggingface" / "README.md", out / "README.md")
        api = HfApi()
        api.create_repo(repo_id, repo_type="space", space_sdk="docker", exist_ok=True)
        api.upload_folder(repo_id=repo_id, repo_type="space", folder_path=out)
    print(f"https://huggingface.co/spaces/{repo_id}")


if __name__ == "__main__":
    main(sys.argv[1])
