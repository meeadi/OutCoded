"""'Why was I wrong?': ask Claude (Haiku) why a player's wrong pick was tempting.

Grounded on purpose: Claude gets the question, every option, the right answer,
the player's pick, the official explanation and, for AI-made questions, what the
code really printed in the sandbox. It explains the mistake; it never decides
what's right.
"""

from dataclasses import dataclass

MODEL = "claude-haiku-5-5"
PRICE_IN, PRICE_OUT = 0.10, 0.50  # US dollars per million tokens
LETTERS = "ABCD"
MAX_CHARS = 900  # a few sentences; anything longer is cut at a sentence end

SYSTEM = """You help players of OutCoded, a quiz game where people read short code and
pick what it does. A player just picked a wrong option. In 2 or 3 short sentences, say why
their pick is a tempting mistake, exactly where that line of thinking goes wrong, and what
really happens.

Rules:
- The right answer you're given has been checked. Never doubt or contradict it.
- Stick to this question. Don't just repeat the official explanation.
- Plain text only: no markdown, headings or lists. Short code like `x += 1` is fine.
- Talk to the player ("you"): friendly, brief, never condescending."""


class ExplainFailed(Exception):
    """Claude answered, but not with a usable explanation."""


@dataclass
class Explanation:
    text: str
    model: str
    input_tokens: int
    output_tokens: int

    @property
    def cost_usd(self) -> float:
        return (self.input_tokens * PRICE_IN + self.output_tokens * PRICE_OUT) / 1_000_000


def problem_with(attempt: dict) -> str | None:
    """Why this answer can't be explained, or None if it can."""
    if attempt["mode"] != "solo":
        return "Explanations are for practice answers."
    if attempt["answered_at"] is None:
        return "Answer the question first."
    if attempt["is_correct"]:
        return "You got this one right."
    if attempt["chosen_index"] is None:
        return "You didn't pick an answer, so there's no mistake to explain."
    return None


def build_prompt(question: dict, chosen_index: int) -> str:
    """Everything Claude needs to know about the question and the player's pick."""
    options = question["options"]
    right = question["correct_index"]
    lines = [f"Question: {question['prompt']}"]
    if question.get("code"):
        lines.append(f"Code ({question.get('language') or 'none'}):\n{question['code']}")
    lines.append("Options:")
    lines += [f"{LETTERS[i]}) {option}" for i, option in enumerate(options)]
    lines.append(f"Right answer: {LETTERS[right]}) {options[right]}")
    lines.append(f"The player picked: {LETTERS[chosen_index]}) {options[chosen_index]}")
    if question.get("explanation"):
        lines.append(f"Official explanation: {question['explanation']}")
    printed = ((question.get("ai_meta") or {}).get("verification") or {}).get("output")
    if printed:
        lines.append(f"What the code really printed when we ran it: {printed}")
    lines.append("\nWhy was their pick wrong?")
    return "\n".join(lines)


def text_of(content: list) -> str:
    """The reply's text, ignoring thinking blocks, tidied and kept short."""
    text = " ".join(b.text for b in content if getattr(b, "type", None) == "text")
    text = " ".join(text.split())  # one paragraph, no stray line breaks
    if len(text) > MAX_CHARS:
        cut = text[:MAX_CHARS]
        text = cut[: cut.rfind(". ") + 1] or cut.rstrip() + "…"
    return text


async def ask_claude(api_key: str, question: dict, chosen_index: int, model: str = MODEL) -> Explanation:
    import anthropic

    client = anthropic.AsyncAnthropic(api_key=api_key, timeout=30, max_retries=1)
    response = await client.messages.create(
        model=model,
        # Haiku 5.5 may think first, and thinking counts toward max_tokens: leave room.
        max_tokens=1500,
        output_config={"effort": "low"},
        system=SYSTEM,
        messages=[{"role": "user", "content": build_prompt(question, chosen_index)}],
    )
    if response.stop_reason == "refusal":
        raise ExplainFailed("Claude declined to answer")
    text = text_of(response.content)
    if not text:
        raise ExplainFailed(f"no text (stop_reason: {response.stop_reason})")
    return Explanation(text, model, response.usage.input_tokens, response.usage.output_tokens)