# Privacy

VERITY has no accounts, analytics or advertising cookies.

| What you do | Where your text goes |
|---|---|
| Type in the editor, grammar check | Stays in your browser (Harper, WebAssembly) |
| Optional language models (AI-text signal, meaning check, neural rewrite) | Stays in your browser. Model files are downloaded from huggingface.co, which sees your IP address |
| Style analysis, rewrite, AI-text analysis, similarity, compare | Sent over HTTPS to the VERITY API, processed in memory, not written to disk or logs |
| Similarity with **Search public sources** on | The API also sends short phrases taken from your text to Wikipedia, OpenAlex, Crossref, arXiv (and Semantic Scholar or CORE if the operator configured keys). Turn the option off to prevent this |
| Version history, settings, writing profile | Your browser's local storage only; delete them in the app or by clearing site data |

If the operator sets `CONTACT_URL`, that address identifies the service to those source APIs.
Removing the variable stops sending it.

Background similarity jobs keep their **result** (which quotes matched passages)
in server memory for at most 15 minutes, readable only with the random job id.

The host of a deployment (for the public one: GitHub Pages and Render) keeps its
own network logs, such as IP address and request path, under its own policy.

The writing profile keeps averages and frequent terms. The samples you paste are
discarded. Your documents are never used to train anything.

More detail: [docs/PRIVACY_AND_DATA_HANDLING.md](docs/PRIVACY_AND_DATA_HANDLING.md).
