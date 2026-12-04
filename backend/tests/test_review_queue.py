"""The dashboard's review queue rules (dashboard/review.py)."""

from dashboard import review


def draft(**overrides) -> dict:
    d = {
        "id": 1,
        "slug": "py-generator-exhausted",
        "format": "predict_output",
        "category": "python",
        "language": "python",
        "ai_meta": {"verification": {"status": "verified"}, "similar": None},
    }
    d.update(overrides)
    return d


def form(**overrides) -> dict:
    f = {
        "prompt": " What does this print? ",
        "code": "\nprint(sum(x for x in range(4)))\n",
        "options": ["6", "10", "0", ""],
        "correct": "A",
        "explanation": "0 + 1 + 2 + 3.",
        "difficulty": "hard",
        "time_limit_s": 25,
    }
    f.update(overrides)
    return f


def test_verdict_reads_the_sandbox_result():
    assert review.verdict(draft()["ai_meta"])[:2] == ("verified", "✅")
    assert review.verdict({"verification": {"status": "mismatch"}})[1] == "❌"
    assert review.verdict(None)[0] == "unverified"


def test_good_edits_are_cleaned_up_for_saving():
    fields, problems = review.edited_question(draft(), form())
    assert problems == []
    assert fields["prompt"] == "What does this print?" and fields["code"] == "print(sum(x for x in range(4)))"
    assert fields["options"] == ["6", "10", "0"]  # the empty fourth option is dropped
    assert fields["difficulty"] == "hard" and fields["rating"] == 1700.0


def test_bad_edits_are_refused_with_reasons():
    fields, problems = review.edited_question(draft(), form(options=["6", "6", "", ""], explanation=" "))
    assert fields is None
    assert any("identical" in p for p in problems) and any("explanation" in p for p in problems)
    fields, problems = review.edited_question(draft(), form(correct="D"))
    assert fields is None and any("empty" in p for p in problems)


def test_only_verified_drafts_without_lookalikes_are_bulk_approved():
    drafts = [
        draft(id=1),
        draft(id=2, ai_meta={"verification": {"status": "unverified"}}),
        draft(id=3, ai_meta={"verification": {"status": "verified"}, "similar": {"slug": "x", "score": 0.9}}),
        draft(id=4, ai_meta=None),
    ]
    assert review.ready_to_approve(drafts) == [1]