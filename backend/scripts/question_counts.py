"""How many questions there are, by topic, status and where they came from.

Usage (from the backend folder, venv on):
    python scripts/question_counts.py
"""

import asyncio
import sys
from pathlib import Path

import asyncpg

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from app.config import get_settings  # noqa: E402

QUERY = """
    select category, status, source, count(*) as n
    from public.questions
    group by category, status, source
    order by category, status, source
"""


async def main() -> None:
    conn = await asyncpg.connect(get_settings().database_url)
    try:
        rows = await conn.fetch(QUERY)
    finally:
        await conn.close()
    print(f"  {'topic':<12} {'status':<8} {'from':<5} {'count':>5}")
    for r in rows:
        print(f"  {r['category']:<12} {r['status']:<8} {r['source']:<5} {r['n']:>5}")
    active = sum(r["n"] for r in rows if r["status"] == "active")
    print(f"\n{active} active (what players get)")


if __name__ == "__main__":
    asyncio.run(main())