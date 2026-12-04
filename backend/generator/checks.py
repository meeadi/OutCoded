"""Compare what a snippet really printed with the answer the AI claimed.

verify() returns one of:
    verified    the real output is the AI's correct option, and no other option
    mismatch    the real output is a different option, or none of them: the AI was wrong
    ambiguous   the real output matches more than one option
    error       the snippet couldn't run (timed out, or broke where it shouldn't)
    unverified  not something we can run (a spot-the-bug or quickfire question)
"""

import re

from generator.sandbox import RunResult

RUNNABLE = {"python", "javascript", "sql"}

# "TypeError: can only concatenate..." -> "TypeError". Python and JavaScript both look like this.
ERROR_NAME = re.compile(r"^\s*(?:Uncaught\s+)?([A-Z][A-Za-z]*(?:Error|Exception))\b", re.MULTILINE)


def runnable(question: dict) -> bool:
    return question["format"] == "predict_output" and question.get("language") in RUNNABLE


def normalize(text: str) -> str:
    """Trim each line and the whole thing; keep everything else exactly."""
    return "\n".join(line.rstrip() for line in text.strip().splitlines())


def squash(text: str) -> str:
    """Ignore all whitespace: "[1, 2]" and "[1,2]" are the same answer."""
    return re.sub(r"\s+", "", text)


def observed(result: RunResult, language: str) -> str | None:
    """What the snippet "printed", as a player would see it. None if it never finished.

    A crash counts as an answer too: "What does this print?" -> "TypeError".
    """
    if result.timed_out:
        return None
    if result.exit_code == 0:
        return normalize(result.stdout)
    if language == "sql":
        return "ERROR"
    names = ERROR_NAME.findall(result.stderr)
    return names[-1] if names else None


def matching_options(seen: str, options: list[str]) -> list[int]:
    """Which options say what was seen. Exact first; whitespace-blind if nothing matches exactly."""
    exact = [i for i, o in enumerate(options) if normalize(o) == seen]
    if exact:
        return exact
    loose = [i for i, o in enumerate(options) if squash(o) == squash(seen)]
    if loose:
        return loose
    # An error: "TypeError" also matches "a TypeError is raised", "Error".
    if re.fullmatch(r"[A-Z][A-Za-z]*(Error|Exception)|ERROR", seen):
        word = re.compile(rf"\b{re.escape(seen)}\b", re.IGNORECASE)
        return [i for i, o in enumerate(options) if word.search(o)]
    return []


def verify(question: dict, result: RunResult | None) -> dict:
    """Judge one question against its sandbox run. Returns what the review queue shows."""
    if result is None or not runnable(question):
        return {"status": "unverified"}
    seen = observed(result, question["language"])
    detail = {
        "output": seen,
        "stdout": result.stdout[-2000:],
        "stderr": result.stderr[-2000:],
        "timed_out": result.timed_out,
    }
    if seen is None:
        return {"status": "error", **detail}
    matches = matching_options(seen, question["options"])
    if len(matches) > 1:
        return {"status": "ambiguous", "matches": matches, **detail}
    if matches == [question["correct_index"]]:
        return {"status": "verified", **detail}
    return {"status": "mismatch", "matches": matches, **detail}