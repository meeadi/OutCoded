"""Catch duplicates: compare question fingerprints (embeddings) by cosine similarity.

1.0 means "the same meaning"; unrelated questions score much lower. Plain Python
on purpose: a few thousand questions x 384 numbers is instant, no extra library.
"""

import math


def cosine(a: list[float], b: list[float]) -> float:
    dot = sum(x * y for x, y in zip(a, b))
    norm = math.sqrt(sum(x * x for x in a)) * math.sqrt(sum(y * y for y in b))
    return dot / norm if norm else 0.0


def most_similar(vector: list[float], others: list[tuple[str, list[float]]]) -> tuple[str | None, float]:
    """The closest other question: (its slug, similarity). (None, 0.0) if there are none."""
    best_slug, best = None, 0.0
    for slug, other in others:
        score = cosine(vector, other)
        if score > best:
            best_slug, best = slug, score
    return best_slug, best


def embedding_text(question: dict) -> str:
    """What gets fingerprinted: the code and its right answer, or the prompt if there's no code.

    Prompts of code questions are mostly boilerplate ("What does this print?", "Table t has
    a column x with three rows..."), which made different questions look like duplicates.
    """
    answer = question["options"][question["correct_index"]]
    code = (question.get("code") or "").strip()
    return f"{code}\n{answer}" if code else f"{question['prompt']}\n{answer}"