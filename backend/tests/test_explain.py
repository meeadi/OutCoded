"""'Why was I wrong?': the rules and the prompt (app/explain.py). No API key needed."""

from datetime import UTC, datetime
from types import SimpleNamespace

from app import explain


def attempt(**overrides) -> dict:
    a = {"mode": "solo", "answered_at": datetime.now(UTC), "is_correct": False, "chosen_index": 1}
    a.update(overrides)
    return a


def question(**overrides) -> dict:
    q = {
        "prompt": "What does this print?",
        "code": "nums = (x * x for x in range(4))\nprint(sum(nums), sum(nums))",
        "language": "python",
        "options": ["14 0", "14 14", "TypeError", "6 6"],
        "correct_index": 0,
        "explanation": "A generator runs out after one pass.",
        "ai_meta": None,
    }
    q.update(overrides)
    return q


def test_only_wrong_practice_answers_can_be_explained():
    assert explain.problem_with(attempt()) is None
    assert "practice" in explain.problem_with(attempt(mode="match"))
    assert "practice" in explain.problem_with(attempt(mode="room"))
    assert "first" in explain.problem_with(attempt(answered_at=None))  # no peeking before answering
    assert "right" in explain.problem_with(attempt(is_correct=True))
    assert "pick" in explain.problem_with(attempt(chosen_index=None))  # ran out of time


def test_prompt_has_the_question_both_answers_and_the_official_explanation():
    text = explain.build_prompt(question(), 1)
    assert "sum(nums), sum(nums)" in text and "Code (python)" in text
    assert "A) 14 0" in text and "D) 6 6" in text
    assert "Right answer: A) 14 0" in text
    assert "The player picked: B) 14 14" in text
    assert "Official explanation: A generator runs out" in text
    assert "really printed" not in text  # no sandbox result for CSV questions


def test_prompt_includes_what_the_sandbox_printed():
    meta = {"verification": {"status": "verified", "output": "14 0"}}
    text = explain.build_prompt(question(ai_meta=meta), 2)
    assert "What the code really printed when we ran it: 14 0" in text
    assert "The player picked: C) TypeError" in text


def test_prompt_without_code():
    text = explain.build_prompt(question(code="", language=None, options=["a", "b", "c"]), 2)
    assert "Code" not in text and "C) c" in text


def test_text_skips_thinking_and_tidies_up():
    blocks = [
        SimpleNamespace(type="thinking", thinking="", signature="x"),
        SimpleNamespace(type="text", text="You expected the generator\nto restart.   It doesn't."),
    ]
    assert explain.text_of(blocks) == "You expected the generator to restart. It doesn't."
    assert explain.text_of([SimpleNamespace(type="thinking", thinking="")]) == ""


def test_long_text_is_cut_at_a_sentence_end():
    long = "This is a sentence. " * 80
    text = explain.text_of([SimpleNamespace(type="text", text=long)])
    assert len(text) <= explain.MAX_CHARS and text.endswith(".")


def test_cost_uses_haiku_prices():
    e = explain.Explanation("x", explain.MODEL, input_tokens=1_000_000, output_tokens=1_000_000)
    assert round(e.cost_usd, 2) == 0.60  # $0.10 in + $0.50 out