# Research report

Short record of the research behind the design (December 2026).

## Questions and answers
**Can AI-written text be detected reliably?** No. Supervised detectors degrade on new models,
domains and edits (RAID), and can be biased against non-native writers (Liang et al.). So VERITY
shows signals with uncertainty, has "mixed" and "insufficient" outcomes, and publishes its own
error rates.

**Can a free service check the whole web or student archives?** No. Public APIs cover parts of
the literature, mostly as abstracts. So every report states its coverage.

**Can a small server run the models?** Not comfortably in about 512 MB, so models run in the browser.

**Where to host for free?** GitHub Pages for the static app; a Render free web service for the API
(sleeps after 15 idle minutes, ephemeral disk). Community reports indicate new free Docker Spaces
on Hugging Face now need PRO; this was not confirmed with an account.

## Source APIs tried
Wikipedia, OpenAlex, Crossref and arXiv answered without keys. Semantic Scholar rate-limited
keyless requests; CORE needs a key.

## Libraries chosen
Harper for grammar, Transformers.js for in-browser inference, Tiptap for editing.

See [SOURCES.md](SOURCES.md) and [REVERSE_ENGINEERING.md](REVERSE_ENGINEERING.md) for scope.
