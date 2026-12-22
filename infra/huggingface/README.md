---
title: VERITY API
emoji: 🔎
colorFrom: indigo
colorTo: green
sdk: docker
app_port: 7860
license: mit
---

# Deploying the API to a Hugging Face Docker Space

As checked on 22 December 2026, community reports say new Docker Spaces on free
CPU hardware need a PRO subscription. Check the current rules before relying on this.

```bash
pip install huggingface_hub
hf auth login                      # your own token, typed into your terminal
python infra/huggingface/push.py <your-username>/verity-api
```

Then set the Space variables `ALLOWED_ORIGINS=https://jean-regis-m.github.io` and
`TRUST_PROXY=1`, and point the web build at the Space with the repository
variable `VITE_API_URL`.
