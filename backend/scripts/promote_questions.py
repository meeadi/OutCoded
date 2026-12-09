"""Copy the AI questions you approved on dev into production.

Usage (from the backend folder, venv on):
    python scripts/promote_questions.py --dry-run     # show what would be copied
    python scripts/promote_questions.py               # copy them

Reads dev from backend/.env and production from backend/.env.production
(a DATABASE_URL and SUPABASE_URL line, like .env; git ignores it, never commit it).
Pick another file with --to.

Copies every active AI question whose slug production doesn't have yet. Ones
already there are left alone, so running it twice is safe. Ratings start
fresh: answers on dev were only you testing.
"""

import argparse
import asyncio
import sys
from pathlib import Path

import asyncpg

BACKEND_DIR = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(BACKEND_DIR))
from app.config import Settings, get_settings  # noqa: E402
from app.db import _init_connection  # noqa: E402
from app.question_bank import INITIAL_RATING  # noqa: E402

# Copied as they are. Status, source and rating are set on the way in.
COLUMNS = [
    "slug", "format", "category", "language", "difficulty", "prompt", "code", "options",
    "correct_index", "explanation", "time_limit_s", "pool", "ai_meta", "ai_rating_guess", "embedding",
]  # fmt: skip

APPROVED = f"""
    select {", ".join(COLUMNS)}
    from public.questions
    where source = 'ai' and status = 'active'
    order by category, slug
"""

INSERT = f"""
    insert into public.questions ({", ".join(COLUMNS)}, rating, status, source)
    values ({", ".join(f"${i}" for i in range(1, len(COLUMNS) + 2))}, 'active', 'ai')
    on conflict (slug) do nothing
"""


async def connect(url: str) -> asyncpg.Connection:
    conn = await asyncpg.connect(url)
    await _init_connection(conn)
    return conn


async def promote(dev_url: str, prod_url: str, dry_run: bool) -> list[str]:
    """Copy approved AI questions from dev to prod. Returns the slugs copied (or to copy)."""
    if dev_url == prod_url:
        sys.exit("Dev and production point at the same database: check your .env files.")
    dev, prod = await connect(dev_url), await connect(prod_url)
    try:
        approved = [dict(r) for r in await dev.fetch(APPROVED)]
        there = {r["slug"] for r in await prod.fetch("select slug from public.questions")}
        new = [q for q in approved if q["slug"] not in there]
        for q in new:
            print(f"  + {q['category']:<11} {q['slug']} ({q['difficulty']})")
        if dry_run or not new:
            return [q["slug"] for q in new]
        async with prod.transaction():
            for q in new:
                values = [q[c] for c in COLUMNS]
                await prod.execute(INSERT, *values, INITIAL_RATING[q["difficulty"]])
        return [q["slug"] for q in new]
    finally:
        await dev.close()
        await prod.close()


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--to", default=".env.production", help="env file for production")
    parser.add_argument("--dry-run", action="store_true", help="show what would be copied, copy nothing")
    args = parser.parse_args()

    target = BACKEND_DIR / args.to
    if not target.exists():
        sys.exit(f"{args.to} not found: create it with production's DATABASE_URL and SUPABASE_URL.")
    prod_url = Settings(_env_file=target).database_url

    copied = asyncio.run(promote(get_settings().database_url, prod_url, args.dry_run))
    if not copied:
        print("Production already has every approved AI question.")
    elif args.dry_run:
        print(f"\n{len(copied)} to copy. Dry run: nothing changed.")
    else:
        print(f"\nCopied {len(copied)} question(s) to production. They're live now.")


if __name__ == "__main__":
    main()