# Paraphrasing engine

`POST /v1/rewrite` with `goal` and `level`.

**Goals:** clarity, fluency, academic, professional, concise, expand, simplify, readability,
paraphrase, technical, conversational.

**Levels:** `light` (mechanics and safest fixes), `moderate`, `extensive` (also splits long
sentences and applies more wording changes).

Paraphrase mode uses the rule engine, so changes are modest: it rewords and restructures where
it can do so safely. The optional in-browser model gives freer paraphrases, subject to review.

Every result passes the checks in [SEMANTIC_PRESERVATION.md](SEMANTIC_PRESERVATION.md).

**Paraphrasing does not remove the need to cite.** If an idea came from a source, cite it however
you word it. The originality workspace offers quotation and citation, never disguise.
