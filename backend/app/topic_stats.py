"""How good a player is at each topic, from every question they've answered.

Accuracy alone is misleading: 90% on easy questions isn't the same as 60% on
hard ones. So each topic gets a skill rating on the same scale as player and
question ratings, using the classic "performance rating": the average rating
of the questions you faced, moved up by as much as 400 points for getting
them all right, or down by as much for getting them all wrong.

    skill = average question rating + 400 * (right - wrong) / (answers + PRIOR)

PRIOR adds a few imaginary 50/50 answers, so 3 lucky answers don't make you
a 2300 in SQL. A topic needs MIN_ANSWERS before it gets a skill at all.
"""

PRIOR = 4  # imaginary half-right answers that pull small samples towards the middle
MIN_ANSWERS = 5  # fewer than this and there's no skill rating yet
MIN_RATING, MAX_RATING = 600, 2600  # keep a streak on a tiny topic from going silly


def skill(answered: int, correct: int, average_rating: float | None) -> float | None:
    """A player's performance rating in one topic, or None with too few answers."""
    if answered < MIN_ANSWERS or average_rating is None:
        return None
    wrong = answered - correct
    value = average_rating + 400 * (correct - wrong) / (answered + PRIOR)
    return max(MIN_RATING, min(MAX_RATING, value))


def strongest_and_weakest(skills: dict[str, float | None]) -> tuple[str | None, str | None]:
    """Best and worst topic by skill. Needs two rated topics to say anything."""
    rated = {t: s for t, s in skills.items() if s is not None}
    if len(rated) < 2:
        return None, None
    best = max(rated, key=lambda t: rated[t])
    worst = min(rated, key=lambda t: rated[t])
    return best, worst if worst != best else None