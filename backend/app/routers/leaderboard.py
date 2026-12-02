"""Leaderboard and public player profiles."""

from datetime import datetime

import asyncpg
from fastapi import APIRouter, Depends, HTTPException, Query, status
from pydantic import BaseModel

from app.auth import CurrentUser, get_current_user
from app.db import get_conn
from app.topic_stats import skill, strongest_and_weakest

router = APIRouter(tags=["leaderboard"])

# New players stay off the leaderboard until they've played this many ranked
# matches, so one lucky win can't put someone at #1.
PLACEMENT_MATCHES = 5


class Record(BaseModel):
    games: int
    wins: int
    losses: int
    draws: int


class LeaderboardRow(BaseModel):
    rank: int
    username: str
    rating: float
    rating_deviation: float
    record: Record


class Leaderboard(BaseModel):
    placement_matches: int
    players: list[LeaderboardRow]
    you: LeaderboardRow | None  # None until you're placed
    your_games: int


class RatingPoint(BaseModel):
    at: datetime
    rating: float


class RecentMatch(BaseModel):
    at: datetime
    opponent: str | None
    result: str  # win / loss / draw
    change: int
    score_you: int
    score_opponent: int
    forfeit: bool


class TopicStat(BaseModel):
    id: str
    name: str
    answered: int
    correct: int
    solved: int  # different questions answered right at least once
    total: int  # questions in the topic
    skill: float | None  # performance rating; None until enough answers


class PlayerProfile(BaseModel):
    username: str
    rating: float
    rating_deviation: float
    joined: datetime
    rank: int | None  # None until placed
    placement_matches: int
    record: Record
    history: list[RatingPoint]  # oldest first, starting at 1500
    recent: list[RecentMatch]  # newest first
    guest: bool  # signed in anonymously (no ranked until they sign up)
    topics: list[TopicStat]  # every topic, practice and matches together
    strongest: str | None  # topic ids; None until two topics have a skill
    weakest: str | None


# One row per player who has played ranked: rating, record and leaderboard rank.
_STANDINGS = """
    with records as (
        select user_id,
               count(*)                                   as games,
               count(*) filter (where result = 'win')     as wins,
               count(*) filter (where result = 'loss')    as losses,
               count(*) filter (where result = 'draw')    as draws
        from public.rating_history
        group by user_id
    )
    select p.id, p.username, p.rating, p.rating_deviation,
           r.games, r.wins, r.losses, r.draws,
           case when r.games >= $1
                then rank() over (
                    partition by r.games >= $1
                    order by p.rating desc
                )
           end as rank
    from public.profiles p
    join records r on r.user_id = p.id
    where p.username is not null
"""


def _row(record: asyncpg.Record) -> LeaderboardRow:
    return LeaderboardRow(
        rank=record["rank"],
        username=record["username"],
        rating=record["rating"],
        rating_deviation=record["rating_deviation"],
        record=Record(
            games=record["games"],
            wins=record["wins"],
            losses=record["losses"],
            draws=record["draws"],
        ),
    )


@router.get("/leaderboard", response_model=Leaderboard)
async def leaderboard(
    limit: int = Query(50, ge=1, le=100),
    user: CurrentUser = Depends(get_current_user),
    conn: asyncpg.Connection = Depends(get_conn),
) -> Leaderboard:
    rows = await conn.fetch(
        f"select * from ({_STANDINGS}) s where rank is not null order by rank, username limit $2",
        PLACEMENT_MATCHES,
        limit,
    )
    mine = await conn.fetchrow(f"select * from ({_STANDINGS}) s where id = $2", PLACEMENT_MATCHES, user.id)
    return Leaderboard(
        placement_matches=PLACEMENT_MATCHES,
        players=[_row(r) for r in rows],
        you=_row(mine) if mine and mine["rank"] is not None else None,
        your_games=mine["games"] if mine else 0,
    )


@router.get("/players/{username}", response_model=PlayerProfile)
async def player_profile(
    username: str,
    _user: CurrentUser = Depends(get_current_user),
    conn: asyncpg.Connection = Depends(get_conn),
) -> PlayerProfile:
    profile = await conn.fetchrow(
        """
        select p.id, p.username, p.rating, p.rating_deviation, p.created_at,
            coalesce(u.is_anonymous, false) as guest
        from public.profiles p
        left join auth.users u on u.id = p.id
        where lower(p.username) = lower($1)
        """,
        username,
    )
    if profile is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "No player with that name.")

    standing = await conn.fetchrow(
        f"select * from ({_STANDINGS}) s where id = $2", PLACEMENT_MATCHES, profile["id"]
    )

    history_rows = await conn.fetch(
        """
        select created_at, rating_before, rating_after
        from public.rating_history
        where user_id = $1
        order by created_at
        """,
        profile["id"],
    )
    history: list[RatingPoint] = []
    if history_rows:
        # Start the line where they started, just before their first ranked match.
        first = history_rows[0]
        history.append(RatingPoint(at=first["created_at"], rating=first["rating_before"]))
        history += [RatingPoint(at=r["created_at"], rating=r["rating_after"]) for r in history_rows]

    recent_rows = await conn.fetch(
        """
        select rh.created_at, rh.result, rh.rating_before, rh.rating_after, m.forfeit,
               opp.username as opponent,
               case when m.host_id = rh.user_id then m.host_score else m.guest_score end as score_you,
               case when m.host_id = rh.user_id then m.guest_score else m.host_score end as score_opponent
        from public.rating_history rh
        join public.matches m on m.id = rh.match_id
        left join public.profiles opp
               on opp.id = case when m.host_id = rh.user_id then m.guest_id else m.host_id end
        where rh.user_id = $1
        order by rh.created_at desc
        limit 10
        """,
        profile["id"],
    )

    topics = await _topic_stats(conn, profile["id"])
    strongest, weakest = strongest_and_weakest({t.id: t.skill for t in topics})

    return PlayerProfile(
        guest=profile["guest"],
        username=profile["username"],
        rating=profile["rating"],
        rating_deviation=profile["rating_deviation"],
        joined=profile["created_at"],
        rank=standing["rank"] if standing else None,
        placement_matches=PLACEMENT_MATCHES,
        record=Record(
            games=standing["games"] if standing else 0,
            wins=standing["wins"] if standing else 0,
            losses=standing["losses"] if standing else 0,
            draws=standing["draws"] if standing else 0,
        ),
        history=history,
        recent=[
            RecentMatch(
                at=r["created_at"],
                opponent=r["opponent"],
                result=r["result"],
                change=round(r["rating_after"]) - round(r["rating_before"]),
                score_you=r["score_you"],
                score_opponent=r["score_opponent"],
                forfeit=r["forfeit"],
            )
            for r in recent_rows
        ],
        topics=topics,
        strongest=strongest,
        weakest=weakest,
    )



async def _topic_stats(conn: asyncpg.Connection, user_id) -> list[TopicStat]:
    """Every topic with how this player has done in it (practice and matches together)."""
    rows = await conn.fetch(
        """
        with answers as (
            select q.category, q.id as question_id, q.rating, coalesce(a.is_correct, false) as correct
            from public.attempts a
            join public.questions q on q.id = a.question_id
            where a.user_id = $1 and a.answered_at is not null
        ),
        per_topic as (
            select category,
                   count(*) as answered,
                   count(*) filter (where correct) as correct,
                   count(distinct question_id) filter (where correct) as solved,
                   avg(rating) as average_rating
            from answers
            group by category
        ),
        sizes as (
            select category, count(*) as total
            from public.questions where status = 'active'
            group by category
        )
        select t.id, t.name,
               coalesce(p.answered, 0) as answered, coalesce(p.correct, 0) as correct,
               coalesce(p.solved, 0) as solved, p.average_rating,
               coalesce(s.total, 0) as total
        from public.topics t
        left join per_topic p on p.category = t.id
        left join sizes s on s.category = t.id
        order by t.sort_order
        """,
        user_id,
    )
    return [
        TopicStat(
            id=r["id"],
            name=r["name"],
            answered=r["answered"],
            correct=r["correct"],
            solved=r["solved"],
            total=r["total"],
            skill=skill(r["answered"], r["correct"], r["average_rating"]),
        )
        for r in rows
    ]