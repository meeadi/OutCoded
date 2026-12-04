"""Generate new questions with Claude, check them, and save them as drafts for review.

Usage (from the backend folder, with Docker running):
    python scripts/generate_questions.py python                 # 5 questions on python
    python scripts/generate_questions.py sql --count 8 --level hard
    python scripts/generate_questions.py git-linux --count 6    # no code: quickfire
    python scripts/generate_questions.py python --dry-run       # check and show, save nothing

For every question it:
  1. runs the code in a locked-down Docker container and checks the real output
     against the AI's answer (Python, JavaScript and SQL "what does this print?"),
  2. compares its fingerprint with every question you have, to catch duplicates,
  3. keeps the AI's difficulty guess next to (not instead of) the real rating.
Survivors are saved with status "draft": approve them in the dashboard's Review tab.

Needs ANTHROPIC_API_KEY in backend/.env, and pip install -r requirements-generator.txt.
"""

import argparse
import asyncio
import sys
from datetime import UTC, datetime
from pathlib import Path

import asyncpg

BACKEND_DIR = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(BACKEND_DIR))
from app.config import get_settings  # noqa: E402
from app.db import _init_connection  # noqa: E402
from app.question_bank import INITIAL_RATING, REQUIRED_COLUMNS, TOPICS, validate_rows  # noqa: E402
from generator import checks, llm, sandbox, similarity  # noqa: E402

CODE_TOPICS = {"python": "python", "javascript": "javascript", "sql": "sql"}
COLUMNS = sorted(REQUIRED_COLUMNS | {"category"})

BANK = """
    select id, slug, category, format, language, prompt, code, options, correct_index,
           rating, rating_deviation, status, embedding
    from public.questions
    where status <> 'retired'
"""

INSERT = """
    insert into public.questions (
        slug, format, category, language, difficulty, prompt, code, options, correct_index,
        explanation, time_limit_s, status, rating, pool, source, ai_meta, ai_rating_guess, embedding
    )
    values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, 'draft', $12, 'both', 'ai', $13, $14, $15)
"""


def calibrated_examples(bank: list[dict], topic: str, limit: int = 6) -> list[dict]:
    """The best-calibrated live questions in a topic, spread from easy to hard."""
    live = [q for q in bank if q["category"] == topic and q["status"] == "active"]
    live.sort(key=lambda q: q["rating_deviation"])  # most answers first
    chosen = sorted(live[: limit * 2], key=lambda q: q["rating"])
    step = max(1, len(chosen) // limit)
    return chosen[::step][:limit]


def unique_slug(slug: str, taken: set[str]) -> str:
    candidate, n = slug, 2
    while candidate in taken:
        candidate, n = f"{slug}-{n}", n + 1
    taken.add(candidate)
    return candidate


def why_failed(question: dict, verification: dict) -> str:
    claimed = question["options"][question["correct_index"]]
    if verification["timed_out"]:
        return "error: it never finished (ran out of time)"
    if verification["status"] == "error":
        last = (verification["stderr"].strip().splitlines() or ["no output"])[-1]
        return f"error: it crashed in a way no option describes ({last[:80]})"
    if verification["status"] == "ambiguous":
        return f"ambiguous: it printed {verification['output']!r}, which more than one option says"
    return f"mismatch: it printed {verification['output']!r}, the AI said {claimed!r}"


def check_candidates(
    candidates: list[dict],
    topic: str,
    bank: list[dict],
    embed,
    run_snippet,
    sql_run,
    duplicate_at: float,
    similar_at: float,
) -> list[dict]:
    """Validate, run and compare every candidate. Returns one verdict per candidate."""
    taken = {q["slug"] for q in bank}
    known = [(q["slug"], q["embedding"]) for q in bank if q["embedding"]]
    verdicts = []
    for candidate in candidates:
        row = llm.as_row(candidate, topic)
        result = validate_rows([row], COLUMNS)
        if not result.ok:
            verdicts.append({"slug": row["slug"] or "?", "keep": False, "why": "; ".join(result.errors)})
            continue
        q = result.questions[0]
        q["slug"] = unique_slug(q["slug"], taken)
        setup = candidate.get("setup") or ""

        run = None
        if checks.runnable(q):
            if q["language"] == "sql":
                run = sql_run(setup, q["code"] or "")
            else:
                run = run_snippet(q["language"], q["code"] or "")
        verification = checks.verify(q, run)

        vector = embed([similarity.embedding_text(q)])[0]
        closest, score = similarity.most_similar(vector, known)

        verdict = {"slug": q["slug"], "question": q, "verification": verification, "keep": True, "why": ""}
        if verification["status"] in ("mismatch", "ambiguous", "error"):
            verdict["keep"] = False
            verdict["why"] = why_failed(q, verification)
        elif score >= duplicate_at:
            verdict["keep"] = False
            verdict["why"] = f"duplicate of {closest} ({score:.2f})"
        verdict["meta"] = {
            "verification": verification,
            "setup": setup or None,
            "rating_reason": candidate.get("rating_reason"),
            "similar": {"slug": closest, "score": round(score, 3)} if closest and score >= similar_at else None,
            "closest": {"slug": closest, "score": round(score, 3)} if closest else None,
        }
        verdict["guess"] = candidate.get("rating_guess")
        verdict["vector"] = vector
        if verdict["keep"]:
            known.append((q["slug"], vector))  # so two new ones can't duplicate each other
        verdicts.append(verdict)
    return verdicts


def report(verdicts: list[dict]) -> None:
    for v in verdicts:
        mark = "✓" if v["keep"] else "✗"
        if not v.get("question"):
            print(f"  {mark} {v['slug']}: {v['why']}")
            continue
        q, status = v["question"], v["verification"]["status"]
        closest = v["meta"]["closest"]
        near = f" · closest {closest['slug']} {closest['score']:.2f}" if closest else ""
        line = f"  {mark} {q['slug']} · {status} · guess {v['guess']} ({q['difficulty']}){near}"
        print(line + (f"\n      {v['why']}" if v["why"] else ""))


async def generate(args, ask=llm.ask_claude, make_embedder=None) -> int:
    """The whole run. ask and make_embedder can be swapped out (the tests do)."""
    settings = get_settings()
    if ask is llm.ask_claude and not settings.anthropic_api_key:
        sys.exit("Add ANTHROPIC_API_KEY=... to backend/.env first.")
    fmt = args.format or ("predict_output" if args.topic in CODE_TOPICS else "quickfire")
    if fmt == "predict_output" and args.topic in CODE_TOPICS and not args.no_sandbox:
        if not sandbox.docker_available():
            sys.exit("Docker isn't running. Start OrbStack (or Docker Desktop) and try again.")

    if make_embedder is None:
        from generator.embeddings import Embedder

        make_embedder = Embedder
    print("Loading the fingerprint model (the first run downloads it once)...")
    embedder = make_embedder()

    conn = await asyncpg.connect(settings.database_url)
    try:
        await _init_connection(conn)
        bank = [dict(r) for r in await conn.fetch(BANK)]

        # Fingerprint any question that doesn't have one yet (your CSV ones, the first time).
        missing = [q for q in bank if not q["embedding"]]
        if missing:
            print(f"Fingerprinting {len(missing)} existing question(s)...")
            vectors = embedder.embed([similarity.embedding_text(q) for q in missing])
            for q, vector in zip(missing, vectors):
                q["embedding"] = vector
            await conn.executemany(
                "update public.questions set embedding = $2 where id = $1",
                [(q["id"], q["embedding"]) for q in missing],
            )

        in_topic = [q for q in bank if q["category"] == args.topic]
        avoid = [q["prompt"] + (f" | {q['code'].splitlines()[0]}" if q["code"] else "") for q in in_topic][:60]
        prompt = llm.build_prompt(
            args.topic, args.count, fmt, args.level, calibrated_examples(bank, args.topic), avoid
        )
        print(f"Asking {args.model} for {args.count} {fmt} question(s) on {args.topic}...")
        draft = ask(settings.anthropic_api_key, prompt, args.count, args.model)
        print(f"Got {len(draft.questions)}. Checking them...")

        needs_sql = args.topic == "sql" and fmt == "predict_output" and not args.no_sandbox
        sql_box = sandbox.SqlSandbox() if needs_sql else None
        try:
            if sql_box:
                sql_box.__enter__()
            no_run = lambda *_: None  # noqa: E731
            verdicts = check_candidates(
                draft.questions,
                args.topic,
                bank,
                embedder.embed,
                no_run if args.no_sandbox else sandbox.run_snippet,
                sql_box.run if sql_box else no_run,
                args.duplicate,
                args.similar,
            )
        finally:
            if sql_box:
                sql_box.__exit__()

        report(verdicts)
        kept = [v for v in verdicts if v["keep"] or (args.keep_failed and v.get("question"))]
        print(f"\n{sum(v['keep'] for v in verdicts)} of {len(verdicts)} passed. Cost: ${draft.cost_usd:.4f}")

        if args.dry_run:
            print("Dry run: nothing saved.")
            return 0
        now = datetime.now(UTC).isoformat()
        async with conn.transaction():
            for v in kept:
                q = v["question"]
                meta = {**v["meta"], "model": draft.model, "generated_at": now, "passed": v["keep"]}
                await conn.execute(
                    INSERT,
                    q["slug"], q["format"], q["category"], q["language"], q["difficulty"],
                    q["prompt"], q["code"], q["options"], q["correct_index"], q["explanation"],
                    q["time_limit_s"], INITIAL_RATING[q["difficulty"]], meta, v["guess"], v["vector"],
                )
        print(f"Saved {len(kept)} draft(s). Review them in the dashboard (streamlit run dashboard/app.py).")
        return len(kept)
    finally:
        await conn.close()


def parse_args(argv: list[str] | None = None):
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("topic", choices=sorted(TOPICS))
    parser.add_argument("--count", type=int, default=5, choices=range(1, 11), metavar="1-10")
    parser.add_argument("--format", choices=["predict_output", "spot_bug", "quickfire"])
    parser.add_argument("--level", choices=["mixed", "easy", "medium", "hard"], default="mixed")
    parser.add_argument("--model", default=llm.MODEL, choices=sorted(llm.PRICES))
    parser.add_argument("--dry-run", action="store_true", help="check and show, but save nothing")
    parser.add_argument("--keep-failed", action="store_true", help="save failed ones too (as drafts)")
    parser.add_argument("--no-sandbox", action="store_true", help="skip running code (marks it unverified)")
    parser.add_argument("--duplicate", type=float, default=0.97, help="similarity that counts as a duplicate")
    parser.add_argument("--similar", type=float, default=0.90, help="similarity worth flagging for review")
    return parser.parse_args(argv)


if __name__ == "__main__":
    asyncio.run(generate(parse_args()))