import pytest

from verity.text import sentences
from verity.writing import rules
from verity.writing.analyze import findings, readability
from verity.writing.humanize import rewrite
from verity.writing.protect import find_protected
from verity.writing.validate import validate


def fix(text, goal="clarity", level="extensive", **kw):
    return rewrite(text, goal=goal, level=level, **kw)["revised"]


def test_sentences_keep_offsets_and_abbreviations():
    text = "Dr. Smith measured 3.5 mm, e.g. twice. It worked."
    found = sentences(text)
    assert [s.text for s in found] == ["Dr. Smith measured 3.5 mm, e.g. twice.", "It worked."]
    assert all(text[s.start : s.end] == s.text for s in found)


@pytest.mark.parametrize(
    ("before", "after"),
    [
        ("We left in order to eat.", "We left to eat."),
        ("It is important to note that in order to use it, you must log in.", "To use it, you must log in."),
        ("The tool is able to parse files.", "The tool can parse files."),
        ("This is a a test.", "This is a test."),
        ("We saw an unit.", "We saw a unit."),
        ("The model — which was small — won.", "The model, which was small, won."),
        ("The model — small, fast and cheap — won.", "The model (small, fast and cheap) won."),
        ("The results were clear and strong — they were not expected.", "The results were clear and strong. They were not expected."),
        ("We tested three things — speed, cost and accuracy.", "We tested three things: speed, cost and accuracy."),
    ],
)
def test_rewrites(before, after):
    assert fix(before) == after


def test_numeric_ranges_and_hyphenated_names_keep_their_dashes():
    text = "See pages 10 – 20 on Bose–Einstein statistics."
    assert fix(text) == text


def test_repeated_transition_is_removed_but_the_first_is_kept():
    out = fix("Moreover, the plan works. Moreover, it is cheap.")
    assert out == "Moreover, the plan works. It is cheap."


def test_protected_spans_are_never_edited():
    text = (
        'He wrote “in order to utilize the data” (Utilize, 2020) and `in order to` plus $a — b$ '
        "at https://example.org/in-order-to [3]."
    )
    out = fix(text)
    for span in ["“in order to utilize the data”", "(Utilize, 2020)", "`in order to`", "$a — b$", "https://example.org/in-order-to", "[3]"]:
        assert span in out


def test_user_terminology_is_protected():
    assert "utilize" in fix("We utilize the cache.", terminology=["utilize"])
    assert fix("We utilize the cache.") == "We use the cache."


def test_reference_list_is_read_only():
    text = "Body text is here.\n\nReferences\nSmith, J. (2020). In order to utilize -- things."
    assert fix(text) == text


def test_levels_limit_how_much_changes():
    text = "We utilize it  in order to win."
    assert fix(text, level="light") == "We utilize it in order to win."
    assert fix(text, level="moderate") == "We utilize it to win."
    assert fix(text, level="extensive") == "We use it to win."


def test_academic_expands_and_conversational_contracts():
    assert fix("We can't stop.", goal="academic") == "We cannot stop."
    assert fix("We do not stop here.", goal="conversational") == "We don't stop here."


def test_edits_are_non_overlapping_and_reproduce_the_revision():
    text = "Furthermore, it is very important to note that we utilize a lot of data — really. " * 4
    result = rewrite(text, goal="professional", level="extensive")
    edits = result["edits"]
    assert all(a["end"] <= b["start"] for a, b in zip(edits, edits[1:], strict=False))
    assert all(text[e["start"] : e["end"]] == e["original"] for e in edits)
    assert rules.apply(text, [rules.Edit(**e) for e in edits]) == result["revised"]


@pytest.mark.parametrize(
    ("original", "revised", "check"),
    [
        ("It rose 40% in 2020.", "It rose 45% in 2020.", "numbers"),
        ("The drug is not safe.", "The drug is safe.", "negation"),
        ("It works (Lee, 2019).", "It works.", "citations"),
        ('She said "no more".', 'She said "more".', "quotations"),
        ("NASA built the probe.", "The agency built the probe.", "names"),
        ("The mass is 5 kg.", "The mass is 5 g.", "units"),
    ],
)
def test_validation_catches_changed_facts(original, revised, check):
    report = validate(original, revised)
    assert report["verdict"] == "fail"
    assert any(c["name"] == check and c["status"] == "fail" for c in report["checks"])


def test_validation_flags_certainty_changes_and_passes_identity():
    assert validate("It may cause harm.", "It causes harm.")["verdict"] == "review"
    assert validate("It works well.", "It works well.")["verdict"] == "pass"


def test_findings_point_at_real_passages():
    text = (
        "In today's world, data is everywhere. The system reads files. The system stores files. "
        "The system deletes files. It plays a crucial role in the office."
    )
    found = findings(text)
    assert {"repeated-opening", "generic-opening", "importance-claim"} <= {f["kind"] for f in found}
    assert all(text[f["start"] : f["end"]] == f["passage"] for f in found)


def test_formal_technical_prose_is_not_flagged_for_being_formal():
    text = "The eigenvalues of a Hermitian operator are real. Consequently, observable quantities are represented by such operators."
    assert findings(text) == []


def test_readability_of_empty_and_normal_text():
    assert readability("")["words"] == 0
    assert readability("The cat sat. The dog ran.")["sentences"] == 2


def test_protect_finds_citation_styles():
    kinds = [p.kind for p in find_protected("A (Smith et al., 2019, p. 4) B [1, 2] C (n.d.)")]
    assert kinds.count("citation") == 3


def test_a_word_ending_in_an_is_not_read_as_an_article():
    for text in ("The librarian is able to help.", "A human is able to judge this.", "The plan is able to work."):
        revised = rewrite(text, goal="clarity", level="moderate")["revised"]
        assert revised == text.replace("is able to", "can")


def test_wordy_phrases_are_findings_but_quoted_ones_are_not():
    from verity.writing.analyze import findings

    text = 'The sensor works in order to help. She wrote "in order to" on the board.'
    wordy = [f for f in findings(text) if f["kind"] == "wordiness"]
    assert [f["passage"] for f in wordy] == ["in order to"]
    assert "to" in wordy[0]["suggestion"]
