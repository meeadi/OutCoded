"""The question generator's logic: no Docker, no API key, no database needed."""

import importlib.util
from pathlib import Path
from types import SimpleNamespace

from generator import checks, llm, similarity
from generator.sandbox import RunResult

SCRIPT = Path(__file__).resolve().parents[1] / "scripts" / "generate_questions.py"
spec = importlib.util.spec_from_file_location("generate_questions", SCRIPT)
gen = importlib.util.module_from_spec(spec)
spec.loader.exec_module(gen)


def q(**overrides) -> dict:
    question = {
        "format": "predict_output",
        "language": "python",
        "options": ["14 0", "14 14", "TypeError", "6 6"],
        "correct_index": 0,
        "prompt": "What does this print?",
        "code": "nums = (x * x for x in range(4))\nprint(sum(nums), sum(nums))",
    }
    question.update(overrides)
    return question


def ran(stdout="", stderr="", code=0, timed_out=False) -> RunResult:
    return RunResult(stdout, stderr, None if timed_out else code, timed_out)


# ------------------------------------------------------------------ checks
def test_real_output_matching_the_claimed_answer_is_verified():
    assert checks.verify(q(), ran("14 0\n"))["status"] == "verified"


def test_output_matching_another_option_is_a_mismatch():
    result = checks.verify(q(), ran("14 14\n"))
    assert result["status"] == "mismatch" and result["matches"] == [1]


def test_output_matching_nothing_is_a_mismatch():
    assert checks.verify(q(), ran("15 0\n"))["status"] == "mismatch"


def test_whitespace_differences_dont_matter():
    assert checks.verify(q(options=["[1, 2]", "[2, 1]", "[]", "None"]), ran("[1,2]\n"))["status"] == "verified"


def test_a_crash_counts_as_its_error_name():
    traceback = 'Traceback (most recent call last):\n  File "<stdin>", line 1\nTypeError: can only concatenate str'
    assert checks.verify(q(correct_index=2), ran(stderr=traceback, code=1))["status"] == "verified"
    node = "file:///x.js:1\nconsole.log(a.b)\n\nTypeError: Cannot read properties of undefined"
    assert checks.observed(ran(stderr=node, code=1), "javascript") == "TypeError"


def test_an_error_word_inside_an_option_matches():
    question = q(options=["a TypeError is raised", "None", "0", "1"], correct_index=0)
    assert checks.verify(question, ran(stderr="TypeError: nope", code=1))["status"] == "verified"


def test_sql_errors_match_an_error_option():
    question = q(language="sql", options=["ERROR", "0", "NULL", "1"], correct_index=0)
    assert checks.verify(question, ran(stderr="ERROR:  division by zero", code=3))["status"] == "verified"


def test_timeouts_and_unknown_crashes_are_errors():
    assert checks.verify(q(), ran(timed_out=True))["status"] == "error"
    assert checks.verify(q(), ran(stderr="Segmentation fault", code=139))["status"] == "error"


def test_two_matching_options_are_ambiguous():
    question = q(options=["1 2", "1  2", "3", "4"])
    assert checks.verify(question, ran("1 2"))["status"] == "verified"  # exact match wins
    assert checks.verify(q(options=["1, 2", "1 ,2", "3", "4"]), ran("1,2"))["status"] == "ambiguous"


def test_questions_without_runnable_code_are_unverified():
    assert checks.verify(q(format="quickfire", language=None), None)["status"] == "unverified"
    assert checks.verify(q(format="spot_bug"), None)["status"] == "unverified"
    assert not checks.runnable(q(language="java"))


# ------------------------------------------------------------------ similarity
def test_cosine_similarity():
    assert similarity.cosine([1, 0], [1, 0]) == 1.0
    assert similarity.cosine([1, 0], [0, 1]) == 0.0
    assert similarity.cosine([0, 0], [1, 1]) == 0.0
    assert similarity.most_similar([1, 0], [("a", [0, 1]), ("b", [1, 0.1])])[0] == "b"
    assert similarity.most_similar([1, 0], []) == (None, 0.0)


def test_embedding_text_skips_boilerplate_prompts():
    text = similarity.embedding_text(q())
    assert "What does this print?" not in text and "sum(nums)" in text and text.endswith("14 0")
    quickfire = q(format="quickfire", language=None, code="", prompt="What does git stash do?")
    assert similarity.embedding_text(quickfire).startswith("What does git stash do?")


# ------------------------------------------------------------------ the Claude side
def candidate(**overrides) -> dict:
    c = {
        "slug": "py-generator-exhausted",
        "format": "predict_output",
        "language": "python",
        "prompt": "What does this print?",
        "code": "nums = (x * x for x in range(4))\nprint(sum(nums), sum(nums))",
        "setup": "",
        "options": ["14 0", "14 14", "TypeError", "6 6"],
        "correct_index": 0,
        "explanation": "A generator runs out after one pass.",
        "time_limit_s": 25,
        "rating_guess": 1550,
        "rating_reason": "A classic gotcha.",
    }
    c.update(overrides)
    return c


def test_difficulty_follows_the_rating_guess():
    assert [llm.difficulty_for(r) for r in (1200, 1400, 1600, 1601)] == ["easy", "medium", "medium", "hard"]


def test_candidates_pass_the_importers_own_checks():
    result = gen.validate_rows([llm.as_row(candidate(), "python")], gen.COLUMNS)
    assert result.ok, result.errors
    question = result.questions[0]
    assert question["status"] == "draft" and question["difficulty"] == "medium"
    assert question["correct_index"] == 0 and question["options"][0] == "14 0"
    assert llm.as_row(candidate(language="none"), "web")["language"] == ""


def test_parse_reads_the_tool_call():
    blocks = [
        SimpleNamespace(type="text", text="Here you go"),
        SimpleNamespace(type="tool_use", name="submit_questions", input={"questions": [candidate(), "junk"]}),
    ]
    assert llm.parse(blocks) == [candidate()]
    assert llm.parse([SimpleNamespace(type="text", text="no")]) == []


def test_cost_uses_the_price_list():
    draft = llm.Draft([], input_tokens=1_000_000, output_tokens=100_000, model="claude-sonnet-5-5")
    assert round(draft.cost_usd, 2) == 3.0  # $2 in + $1 out


def test_prompt_carries_examples_and_things_to_avoid():
    example = {**q(), "rating": 1612.4}
    text = llm.build_prompt("python", 3, "predict_output", "hard", [example], ["Old one | print(1)"])
    assert "3 new predict_output" in text and "hard" in text
    assert "rating 1612" in text and "answer: 14 0" in text and "Old one" in text


# ------------------------------------------------------------------ the script's decisions
def bank_question(slug, rating, rd=100, status="active", embedding=None, category="python") -> dict:
    return {
        "slug": slug, "category": category, "status": status, "rating": rating,
        "rating_deviation": rd, "embedding": embedding,
    }


def test_examples_are_the_best_calibrated_spread_by_rating():
    bank = [bank_question(f"q{i}", 1200 + i * 50, rd=60 + i) for i in range(20)]
    bank.append(bank_question("draft", 1500, rd=10, status="draft"))
    picked = gen.calibrated_examples(bank, "python", limit=4)
    assert len(picked) == 4 and "draft" not in [p["slug"] for p in picked]
    assert [p["rating"] for p in picked] == sorted(p["rating"] for p in picked)


def test_slugs_are_made_unique():
    taken = {"py-a", "py-a-2"}
    assert gen.unique_slug("py-a", taken) == "py-a-3" and "py-a-3" in taken


def test_check_candidates_keeps_good_ones_and_says_why_others_fail():
    bank = [bank_question("py-old", 1500, embedding=[1.0, 0.0])]
    vectors = {"good": [0.0, 1.0], "copy": [1.0, 0.01], "wrong": [0.6, 0.8]}

    def embed(texts):
        return [vectors["copy" if "copy" in t else "wrong" if "wrong" in t else "good"] for t in texts]

    def run(language, code):
        return ran("14 14\n" if "wrong" in code else "14 0\n")

    candidates = [
        candidate(slug="py-old"),  # slug clash: renamed, not rejected
        candidate(slug="py-copy", prompt="copy of an old one"),
        candidate(slug="py-wrong", code="print('wrong')"),
        candidate(slug="BAD SLUG"),
    ]
    verdicts = gen.check_candidates(candidates, "python", bank, embed, run, None, 0.95, 0.88)
    by = {v["slug"]: v for v in verdicts}
    assert by["py-old-2"]["keep"] and by["py-old-2"]["verification"]["status"] == "verified"
    assert not by["py-copy"]["keep"] and "duplicate of py-old" in by["py-copy"]["why"]
    assert not by["py-wrong"]["keep"] and by["py-wrong"]["why"].startswith("mismatch")
    assert not by["bad slug"]["keep"] and "slug" in by["bad slug"]["why"]


def test_two_new_questions_cant_duplicate_each_other():
    embed = lambda texts: [[1.0, 0.0] for _ in texts]  # noqa: E731
    run = lambda language, code: ran("14 0")  # noqa: E731
    verdicts = gen.check_candidates(
        [candidate(slug="py-one"), candidate(slug="py-two")], "python", [], embed, run, None, 0.95, 0.88
    )
    assert [v["keep"] for v in verdicts] == [True, False]


def test_sql_candidates_run_setup_and_query_together():
    seen = {}

    def sql_run(setup, query):
        seen["setup"], seen["query"] = setup, query
        return ran("3, 1\n")

    sql = candidate(
        slug="sql-count-nulls", language="sql", code="SELECT COUNT(*), COUNT(x) FROM t;",
        setup="CREATE TABLE t (x int); INSERT INTO t VALUES (NULL), (NULL), (3);",
        options=["3, 1", "3, 3", "1, 1", "2, 1"],
    )
    embed = lambda texts: [[0.0, 1.0] for _ in texts]  # noqa: E731
    verdict = gen.check_candidates([sql], "sql", [], embed, None, sql_run, 0.95, 0.88)[0]
    assert verdict["keep"] and "INSERT" in seen["setup"] and seen["query"].startswith("SELECT")
    assert verdict["meta"]["setup"].startswith("CREATE")