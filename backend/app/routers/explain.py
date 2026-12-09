"""'Why was I wrong?' (Phase 3, step 15).

POST /solo/explain {attempt_id} -> a short explanation of why the player's wrong pick
was tempting. Only for practice answers that are already scored and wrong, so the
right answer is never given away early.

Limits: each player gets a few per day, and all players together share a daily budget.
Explanations are cached per question and wrong option, so repeat mistakes are free and
instant. Every request is logged in explanation_requests.
"""

import logging
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Request, status
from pydantic import BaseModel

from app import explain
from app.auth import CurrentUser, get_current_user
from app.config import get_settings

log = logging.getLogger(__name__)
router = APIRouter(prefix="/solo", tags=["practice"])

ATTEMPT = """
    select a.mode, a.answered_at, a.is_correct, a.chosen_index, a.question_id,
           q.prompt, q.code, q.language, q.options, q.correct_index, q.explanation, q.ai_meta
    from public.attempts a
    join public.questions q on q.id = a.question_id
    where a.id = $1 and a.user_id = $2
"""


class ExplainRequest(BaseModel):
    attempt_id: UUID


class ExplainResponse(BaseModel):
    text: str
    remaining: int  # explanations this player has left today


@router.post("/explain", response_model=ExplainResponse)
async def explain_mistake(
    body: ExplainRequest,
    request: Request,
    user: CurrentUser = Depends(get_current_user),
) -> ExplainResponse:
    settings = get_settings()
    if not settings.anthropic_api_key:
        raise HTTPException(status.HTTP_503_SERVICE_UNAVAILABLE, "Explanations aren't switched on.")
    limit = settings.explain_daily_limit
    pool = request.app.state.pool

    # 1. Check everything, then let go of the database while Claude thinks.
    async with pool.acquire() as conn:
        attempt = await conn.fetchrow(ATTEMPT, body.attempt_id, user.id)
        if attempt is None:
            raise HTTPException(status.HTTP_404_NOT_FOUND, "Answer not found.")
        problem = explain.problem_with(dict(attempt))
        if problem:
            raise HTTPException(status.HTTP_409_CONFLICT, problem)

        asked_before = await conn.fetchval(
            "select exists (select 1 from public.explanation_requests where attempt_id = $1)",
            body.attempt_id,
        )
        used = await conn.fetchval(
            "select count(*) from public.explanation_requests"
            " where user_id = $1 and created_at > now() - interval '24 hours'",
            user.id,
        )
        if not asked_before and used >= limit:
            raise HTTPException(
                status.HTTP_429_TOO_MANY_REQUESTS,
                f"You've used your {limit} explanations for today. More tomorrow!",
            )

        text = await conn.fetchval(
            "select text from public.mistake_explanations where question_id = $1 and chosen_index = $2",
            attempt["question_id"],
            attempt["chosen_index"],
        )
        if text is None:
            spent = await conn.fetchval(
                "select coalesce(sum(cost_usd), 0) from public.explanation_requests"
                " where created_at > now() - interval '24 hours'"
            )
            if spent >= settings.explain_daily_budget_usd:
                raise HTTPException(
                    status.HTTP_503_SERVICE_UNAVAILABLE,
                    "Explanations are resting for today. Try again tomorrow!",
                )

    # 2. Not in the cache: ask Claude.
    fresh = None
    if text is None:
        try:
            fresh = await explain.ask_claude(
                settings.anthropic_api_key, dict(attempt), attempt["chosen_index"]
            )
        except Exception:
            log.exception("Explaining attempt %s failed", body.attempt_id)
            raise HTTPException(
                status.HTTP_502_BAD_GATEWAY, "Couldn't get an explanation right now. Try again in a moment."
            ) from None
        text = fresh.text

    # 3. Cache it and log the request (once per answer: asking again is free).
    async with pool.acquire() as conn, conn.transaction():
        if fresh:
            await conn.execute(
                """
                insert into public.mistake_explanations (question_id, chosen_index, text, model)
                values ($1, $2, $3, $4)
                on conflict do nothing
                """,
                attempt["question_id"],
                attempt["chosen_index"],
                fresh.text,
                fresh.model,
            )
        if not asked_before:
            await conn.execute(
                """
                insert into public.explanation_requests (
                    user_id, attempt_id, question_id, chosen_index, cached,
                    model, input_tokens, output_tokens, cost_usd
                )
                values ($1, $2, $3, $4, $5, $6, $7, $8, $9)
                on conflict (attempt_id) do nothing
                """,
                user.id,
                body.attempt_id,
                attempt["question_id"],
                attempt["chosen_index"],
                fresh is None,
                fresh.model if fresh else None,
                fresh.input_tokens if fresh else None,
                fresh.output_tokens if fresh else None,
                fresh.cost_usd if fresh else 0.0,
            )

    return ExplainResponse(text=text, remaining=max(0, limit - used - (0 if asked_before else 1)))