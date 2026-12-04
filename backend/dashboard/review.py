"""The review queue's rules, kept apart from the Streamlit code so they're easy to test."""

from app.question_bank import INITIAL_RATING, REQUIRED_COLUMNS, validate_rows

COLUMNS = sorted(REQUIRED_COLUMNS | {"category"})

# How each sandbox result is shown: icon, then a plain sentence.
VERDICTS = {
    "verified": ("✅", "Verified: the sandbox ran the code and got the AI's answer."),
    "unverified": ("⚪", "Unverified: nothing to run, so this one is your call."),
    "mismatch": ("❌", "Failed: the sandbox got a different answer than the AI."),
    "ambiguous": ("❌", "Failed: more than one option matches what the code printed."),
    "error": ("❌", "Failed: the code didn't finish."),
}


def verdict(meta: dict | None) -> tuple[str, str, str]:
    """(status, icon, sentence) for a draft's ai_meta."""
    status = ((meta or {}).get("verification") or {}).get("status", "unverified")
    icon, sentence = VERDICTS.get(status, VERDICTS["unverified"])
    return status, icon, sentence


def edited_question(draft: dict, form: dict) -> tuple[dict | None, list[str]]:
    """Check your edits with the importer's own rules. Returns (fields to save, problems)."""
    options = [o.strip() for o in form["options"]]
    row = {
        "slug": draft["slug"],
        "format": draft["format"],
        "category": draft["category"],
        "language": draft.get("language") or "",
        "difficulty": form["difficulty"],
        "prompt": form["prompt"],
        "code": form["code"],
        "option_a": options[0],
        "option_b": options[1],
        "option_c": options[2],
        "option_d": options[3],
        "correct": form["correct"],
        "explanation": form["explanation"],
        "time_limit_s": str(form["time_limit_s"]),
        "status": "draft",
    }
    result = validate_rows([row], COLUMNS)
    if not result.ok:
        return None, [e.split(": ", 1)[-1] for e in result.errors]
    q = result.questions[0]
    return {
        "prompt": q["prompt"],
        "code": q["code"],
        "options": q["options"],
        "correct_index": q["correct_index"],
        "explanation": q["explanation"],
        "difficulty": q["difficulty"],
        "rating": INITIAL_RATING[q["difficulty"]],  # drafts were never played: start fresh
        "time_limit_s": q["time_limit_s"],
    }, []


def ready_to_approve(drafts: list[dict]) -> list:
    """Drafts safe to approve in one go: verified by the sandbox, and nothing similar exists."""
    return [
        d["id"]
        for d in drafts
        if verdict(d["ai_meta"])[0] == "verified" and not (d["ai_meta"] or {}).get("similar")
    ]