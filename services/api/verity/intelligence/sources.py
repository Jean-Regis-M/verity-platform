"""What is monitored. Editing this file is how a source is added or removed.

Only these hosts are ever contacted. Nothing read from a source can add one.
"""

from __future__ import annotations

from dataclasses import dataclass


@dataclass(frozen=True)
class Page:
    """An official documentation page. `pattern` picks out the model identifiers printed on it."""

    key: str
    provider: str
    family: str
    url: str
    term: str  # must appear on the page for the family to count as verified
    pattern: str = ""
    kind: str = "model-family"  # model-family | agent-application | inference-provider


PAGES = [
    Page("openai", "OpenAI", "GPT", "https://developers.openai.com/api/docs/models", "GPT",
         r"\bgpt-\d(?:\.\d)?(?:-(?:mini|nano|pro|codex|turbo))?\b"),
    Page("anthropic", "Anthropic", "Claude", "https://platform.claude.com/docs/en/models/overview.md", "Claude",
         r"\bclaude-(?:fable|opus|sonnet|haiku)-\d(?:-\d)?\b"),
    Page("google", "Google", "Gemini", "https://ai.google.dev/gemini-api/docs/models", "Gemini",
         r"\bgemini-\d(?:\.\d)?-(?:pro|flash)(?:-lite)?\b"),
    Page("xai", "xAI", "Grok", "https://docs.x.ai/docs/models", "Grok", r"\bgrok-\d(?:\.\d)?(?:-(?:mini|fast))?\b"),
    Page("deepseek", "DeepSeek", "DeepSeek", "https://api-docs.deepseek.com/", "DeepSeek",
         r"\bdeepseek-(?:chat|reasoner|v\d(?:\.\d)?(?:-(?:pro|flash))?)\b"),
    Page("alibaba", "Alibaba", "Qwen", "https://www.alibabacloud.com/help/en/model-studio/models", "Qwen",
         r"\bqwen\d(?:\.\d)?-(?:max|plus|flash|turbo|coder)\b"),
    Page("meta", "Meta", "Llama", "https://www.llama.com/docs/model-cards-and-prompt-formats/", "Llama"),
    Page("mistral", "Mistral AI", "Mistral", "https://docs.mistral.ai/getting-started/models", "Mistral",
         r"\b(?:mistral|codestral|devstral|magistral|ministral)-(?:large|medium|small|\d+b)(?:-\d{4})?\b"),
    Page("cohere", "Cohere", "Command", "https://docs.cohere.com/docs/models", "Command",
         r"\bcommand-(?:a|r)(?:-plus)?(?:-\d{2}-\d{4})?\b"),
    Page("perplexity", "Perplexity", "Sonar", "https://docs.perplexity.ai/getting-started/models", "Sonar",
         r"\bsonar(?:-(?:pro|reasoning|deep-research))*\b", kind="inference-provider"),
    Page("claude-code", "Anthropic", "Claude Code", "https://code.claude.com/docs/en/overview.md", "Claude Code",
         kind="agent-application"),
    Page("manus", "Manus", "Manus", "https://manus.im/docs/introduction/welcome", "Manus", kind="agent-application"),
]

# hosts a documentation page may redirect to
REDIRECT_HOSTS = {
    "platform.openai.com", "developers.openai.com", "aistudio.google.com", "ai.google.dev", "docs.grok.com", "docs.x.ai",
    "docs.mistral.ai", "dev.meta.ai", "www.llama.com", "llama.developer.meta.com", "docs.perplexity.ai", "manus.im",
    "platform.claude.com", "code.claude.com", "developer.meta.com", "docs.cohere.com", "api-docs.deepseek.com", "www.alibabacloud.com",
}
API_HOSTS = {"huggingface.co", "api.osv.dev", "export.arxiv.org"}
ALLOWED_HOSTS = API_HOSTS | REDIRECT_HOSTS

# Hugging Face organisations watched for newly published open-weight models
HF_ORGS = {
    "openai": "OpenAI", "google": "Google", "meta-llama": "Meta", "Qwen": "Alibaba", "deepseek-ai": "DeepSeek",
    "mistralai": "Mistral AI", "microsoft": "Microsoft", "CohereLabs": "Cohere", "xai-org": "xAI",
}

# Models the web app actually runs, pinned to the revision it loads (apps/web/src/lib/ml.worker.ts)
IN_USE = {
    "Xenova/distilgpt2": "a41c10485c18a64b6606729b6a082330cbd8f49e",
    "Xenova/all-MiniLM-L6-v2": "751bff37182d3f1213fa05d7196b954e230abad9",
    "HuggingFaceTB/SmolLM2-360M-Instruct": "a10cc1512eabd3dde888204e902eca88bddb4951",
}

DATASET_QUERIES = ["ai-generated text detection", "machine-generated text"]
PAPER_QUERIES = ["machine-generated text detection", "academic writing language model detection calibration"]

DAILY, WEEKLY, MONTHLY = "daily", "weekly", "monthly"
CADENCES = (DAILY, WEEKLY, MONTHLY)
