"""Room rules: scoring, standings and question difficulty. No database or
WebSocket code here, so every rule can be unit tested."""

from dataclasses import dataclass

from app import game

MAX_PLAYERS = 50
MIN_ROUNDS, MAX_ROUNDS = 3, 30

# A right answer is worth 500, plus up to 500 more for speed.
BASE_POINTS = 500
MAX_SPEED_BONUS = 500

# Difficulty by calibrated rating, the same bands as the dashboard uses.
DIFFICULTIES: dict[str, tuple[float | None, float | None]] = {
    "easy": (None, 1400),
    "medium": (1400, 1600),
    "hard": (1600, None),
    "any": (None, None),
}


def points(correct: bool, response_ms: int, time_limit_s: int) -> int:
    """500 for a right answer, plus a speed bonus shrinking from 500 (instant) to 0 (time's up)."""
    if not correct:
        return 0
    remaining = max(0.0, 1 - response_ms / (time_limit_s * 1000))
    return BASE_POINTS + round(MAX_SPEED_BONUS * remaining)


@dataclass(frozen=True)
class Verdict:
    chosen: int | None  # original option index, None if nothing was picked
    correct: bool
    timed_out: bool
    response_ms: int
    points: int


def judge(
    chosen: int | None, response_ms: int, correct_index: int, time_limit_s: int, grace_ms: int
) -> Verdict:
    """Score one answer. `response_ms` is measured by the server, from the moment the round started."""
    timed_out = chosen is None or game.is_timed_out(response_ms, time_limit_s, grace_ms)
    correct = not timed_out and chosen == correct_index
    return Verdict(chosen, correct, timed_out, response_ms, points(correct, response_ms, time_limit_s))


def places(scores: dict) -> dict:
    """Standard competition ranking: equal scores share a place, and the next place is skipped
    (scores 900, 700, 700, 400 -> places 1, 2, 2, 4)."""
    ordered = sorted(scores.values(), reverse=True)
    return {key: ordered.index(score) + 1 for key, score in scores.items()}


def distribution(chosen: list[int | None], option_count: int) -> list[int]:
    """How many players picked each option (original order). No answer isn't counted."""
    counts = [0] * option_count
    for c in chosen:
        if c is not None and 0 <= c < option_count:
            counts[c] += 1
    return counts