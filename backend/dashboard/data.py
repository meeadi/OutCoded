"""Read from (and, for cheat-flag reviews, write to) the database.

This connects with DATABASE_URL from backend/.env, which can see everything,
so only ever run the dashboard on your own machine.
"""
import json

import pandas as pd
import psycopg

from app.config import get_settings

ANSWERS = """
    select user_id, question_id, mode, shown_at, response_ms,
           coalesce(is_correct, false) as is_correct, timed_out, chosen_index, away_ms, variant
    from public.attempts
    where answered_at is not null
"""

QUESTIONS = """
    select id, slug, category, format, difficulty, options, correct_index,
           time_limit_s, rating, rating_deviation, status
    from public.questions
    order by slug
"""

PLAYERS = """
    select id, username, rating, rating_deviation, created_at
    from public.profiles
"""

MATCHES = """
    select id, status, rated, forfeit, created_at, finished_at
    from public.matches
"""

FLAGS = """
    select f.id, f.user_id, p.username, f.kind, f.severity, f.status,
           f.evidence, f.first_seen, f.last_seen,
           round(p.rating) as rating, round(p.rating_deviation) as rd
    from public.cheat_flags f
    join public.profiles p on p.id = f.user_id
    order by f.severity desc, f.last_seen desc
"""

PLAYER_ANSWERS = """
    select a.shown_at, q.slug, a.mode, a.is_correct, a.timed_out,
           a.response_ms, a.away_ms, round(q.rating) as question_rating
    from public.attempts a
    join public.questions q on q.id = a.question_id
    where a.user_id = %s and a.answered_at is not null
    order by a.shown_at desc
    limit 100
"""

DRAFTS = """
    select id, slug, category, format, language, difficulty, prompt, code, options,
           correct_index, explanation, time_limit_s, ai_rating_guess, ai_meta, created_at
    from public.questions
    where status = 'draft'
    order by created_at desc, slug
"""

QUESTION_BY_SLUG = """
    select slug, status, prompt, code, options, correct_index, round(rating) as rating
    from public.questions
    where slug = %s
"""

EXPLANATIONS = """
    select r.created_at, r.user_id, r.cached, r.cost_usd, r.chosen_index, q.slug, q.options
    from public.explanation_requests r
    join public.questions q on q.id = r.question_id
    order by r.created_at desc
"""

def _connect() -> psycopg.Connection:
    return psycopg.connect(get_settings().database_url, autocommit=True)


def query(sql: str, params: tuple = ()) -> pd.DataFrame:
    with _connect() as conn, conn.cursor() as cur:
        cur.execute(sql, params)
        columns = [c.name for c in cur.description]
        return pd.DataFrame(cur.fetchall(), columns=columns)


def answers() -> pd.DataFrame:
    df = query(ANSWERS)
    df["shown_at"] = pd.to_datetime(df["shown_at"], utc=True)
    df["is_correct"] = df["is_correct"].astype(bool)
    df["timed_out"] = df["timed_out"].astype(bool)
    return df


def questions() -> pd.DataFrame:
    return query(QUESTIONS)


def players() -> pd.DataFrame:
    return query(PLAYERS)


def matches() -> pd.DataFrame:
    df = query(MATCHES)
    df["finished_at"] = pd.to_datetime(df["finished_at"], utc=True)
    return df


def flags() -> pd.DataFrame:
    return query(FLAGS)


def player_answers(user_id) -> pd.DataFrame:
    return query(PLAYER_ANSWERS, (user_id,))


def set_flag_status(flag_id: int, status: str) -> None:
    with _connect() as conn:
        conn.execute("update public.cheat_flags set status = %s where id = %s", (status, flag_id))

# ------------------------------------------------------------------ review queue (step 14)
def drafts() -> pd.DataFrame:
    """AI-made questions waiting for review. Not cached: the queue changes as you work."""
    return query(DRAFTS)


def question_by_slug(slug: str) -> dict | None:
    df = query(QUESTION_BY_SLUG, (slug,))
    return None if df.empty else df.iloc[0].to_dict()


def save_draft(question_id, fields: dict, approve: bool) -> None:
    """Save your edits to a draft; approving also puts it live (status 'active')."""
    with _connect() as conn:
        conn.execute(
            """
            update public.questions
            set prompt = %s, code = %s, options = %s::jsonb, correct_index = %s,
                explanation = %s, difficulty = %s, rating = %s, time_limit_s = %s,
                status = %s, updated_at = now()
            where id = %s and status = 'draft'
            """,
            (
                fields["prompt"], fields["code"], json.dumps(fields["options"]), fields["correct_index"],
                fields["explanation"], fields["difficulty"], fields["rating"], fields["time_limit_s"],
                "active" if approve else "draft", question_id,
            ),
        )


def reject_draft(question_id) -> None:
    """Drafts were never played, so a rejected one can simply go."""
    with _connect() as conn:
        conn.execute("delete from public.questions where id = %s and status = 'draft'", (question_id,))


def approve_drafts(question_ids: list) -> None:
    """Put several drafts live at once, as they are."""
    with _connect() as conn:
        conn.execute(
            "update public.questions set status = 'active', updated_at = now()"
            " where id = any(%s) and status = 'draft'",
            (list(question_ids),),
        )

# ------------------------------------------------------------------ "why was I wrong?" (step 15)
def explanations() -> pd.DataFrame:
    """Every explanation request, newest first."""
    return query(EXPLANATIONS)