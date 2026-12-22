#!/bin/sh
# Builds the files for the static Hugging Face Space into apps/web/dist.
# Upload them to the Space: root files to /, the assets folder to /assets.
set -e
cd "$(dirname "$0")/../../../apps/web"
BASE_PATH=./ WASM_CDN=1 VITE_API_URL="${VITE_API_URL:-https://verity-api-jrm.onrender.com}" npm run build
rm -f dist/assets/*.wasm
cp ../../infra/huggingface/static/README.md dist/README.md
