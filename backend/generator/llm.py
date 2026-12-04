"""Ask Claude for new questions, in OutCoded's house style.

Claude answers through a "tool" (submit_questions) with a fixed shape, so we
get clean JSON back instead of prose. Each question also carries a rating
guess, anchored on real, calibrated questions from your bank.
"""

from dataclasses import dataclass

MODEL = "claude-sonnet-5-5"
# US dollars per million tokens (input, output). platform.claude.com/docs/en/about-claude/pricing
PRICES = {
    "claude-sonnet-5-5": (2.0, 10.0),
    "claude-haiku-5-5": (0.10, 0.50),
    "claude-opus-5-5": (4.0, 20.0),
}

TOOL = {
    "name": "submit_questions",
    "description": "Hand in the finished questions.",
    "input_schema": {
        "type": "object",
        "properties": {
            "questions": {
                "type": "array",
                "items": {
                    "type": "object",
                    "properties": {
                        "slug": {
                            "type": "string",
                            "description": "lowercase-words-with-dashes, starting with the topic, e.g. py-default-mutable-arg",
                        },
                        "format": {"type": "string", "enum": ["predict_output", "spot_bug", "quickfire"]},
                        "language": {"type": "string", "enum": ["python", "javascript", "sql", "none"]},
                        "prompt": {"type": "string"},
                        "code": {"type": "string", "description": "Shown to players. Empty for quickfire."},
                        "setup": {
                            "type": "string",
                            "description": "SQL only: CREATE TABLE / INSERT statements that build the data the prompt describes. Hidden from players. Empty otherwise.",
                        },
                        "options": {"type": "array", "items": {"type": "string"}, "minItems": 4, "maxItems": 4},
                        "correct_index": {"type": "integer", "minimum": 0, "maximum": 3},
                        "explanation": {"type": "string"},
                        "time_limit_s": {"type": "integer", "minimum": 10, "maximum": 90},
                        "rating_guess": {"type": "integer", "minimum": 800, "maximum": 2400},
                        "rating_reason": {"type": "string", "description": "One short sentence."},
                    },
                    "required": [
                        "slug", "format", "language", "prompt", "code", "setup", "options",
                        "correct_index", "explanation", "time_limit_s", "rating_guess", "rating_reason",
                    ],
                },
            }
        },
        "required": ["questions"],
    },
}

RULES = """You write multiple-choice questions for OutCoded, a competitive game where players
read short code and predict what it does. Players answer against a clock, so questions
must be quick to read but genuinely tricky.

House style:
- predict_output: a complete, runnable snippet that prints exactly ONE line, and the
  question is what it prints. The correct option is that line, character for character.
  If the snippet crashes, the correct option is the error's name, e.g. "TypeError".
- SQL predict_output: the prompt describes the table and its rows in words ("Table t has
  a column x with three rows: 1, 2 and NULL"), `code` is the query players see, and
  `setup` holds the hidden CREATE TABLE / INSERT statements that build exactly that data.
  The query must return exactly ONE row; write multiple columns as "3, 1". PostgreSQL rules.
- spot_bug: code with one real bug; the options describe possible problems.
- quickfire: a short concept question with no code (git, the web, data structures...).
- At most 12 lines of code. No input(), no files, no network, no randomness, no time.
- Four options, all different and all plausible. Wrong options should be the mistakes a
  real programmer makes, not jokes.
- explanation: one or two plain sentences on WHY the answer is right.
- time_limit_s: 20 for quick reads, up to 45 for longer code.
- Test something real (a gotcha, an edge case, a common misconception), never trivia.

Rating guess: OutCoded rates questions like chess players. 1500 means an average player
gets it right about half the time; 1300 is easy, 1700 is hard, 2000 is brutal. Use the
calibrated examples below as your anchors."""


@dataclass
class Draft:
    """What came back from Claude, plus what the call cost."""

    questions: list[dict]
    input_tokens: int
    output_tokens: int
    model: str

    @property
    def cost_usd(self) -> float:
        price_in, price_out = PRICES.get(self.model, (0.0, 0.0))
        return (self.input_tokens * price_in + self.output_tokens * price_out) / 1_000_000


def build_prompt(topic: str, count: int, fmt: str, level: str, examples: list[dict], avoid: list[str]) -> str:
    lines = [f"Write {count} new {fmt} questions on the topic '{topic}'."]
    if level != "mixed":
        lines.append(f"Aim for {level} questions.")
    else:
        lines.append("Spread them from easy to hard.")
    if examples:
        lines.append("\nCalibrated examples from the bank (rating = how hard real players found it):")
        for q in examples:
            code = f"\n  code: {q['code']!r}" if q.get("code") else ""
            answer = q["options"][q["correct_index"]]
            lines.append(f"- rating {round(q['rating'])}: {q['prompt']}{code}\n  answer: {answer}")
    if avoid:
        lines.append("\nThese already exist, so don't repeat them or test the same idea:")
        lines += [f"- {a}" for a in avoid]
    lines.append("\nHand them in with submit_questions.")
    return "\n".join(lines)


def ask_claude(api_key: str, prompt: str, count: int, model: str = MODEL) -> Draft:
    import anthropic  # only the generator needs this library

    client = anthropic.Anthropic(api_key=api_key)
    response = client.messages.create(
        model=model,
        max_tokens=1200 * count + 1000,
        system=RULES,
        tools=[TOOL],
        # Sonnet 5.5 can't be forced to call a tool, so it's asked to (the prompt
        # ends with "Hand them in with submit_questions") and we check that it did.
        tool_choice={"type": "auto"},
        messages=[{"role": "user", "content": prompt}],
    )
    questions = parse(response.content)
    if not questions:
        said = " ".join(b.text for b in response.content if getattr(b, "type", None) == "text")
        raise RuntimeError(f"Claude didn't hand in any questions. It said: {said[:300] or '(nothing)'}")
    return Draft(
        questions=questions,
        input_tokens=response.usage.input_tokens,
        output_tokens=response.usage.output_tokens,
        model=model,
    )


def parse(content: list) -> list[dict]:
    """Pull the questions out of Claude's submit_questions call."""
    for block in content:
        if getattr(block, "type", None) == "tool_use" and block.name == TOOL["name"]:
            questions = block.input.get("questions", [])
            return [q for q in questions if isinstance(q, dict)]
    return []


def difficulty_for(rating: float) -> str:
    """Turn a rating guess into the easy / medium / hard label."""
    if rating < 1400:
        return "easy"
    if rating <= 1600:
        return "medium"
    return "hard"


def as_row(candidate: dict, topic: str) -> dict:
    """Shape a candidate like a CSV row, so the importer's own checks validate it."""
    options = (list(candidate.get("options") or []) + ["", "", "", ""])[:4]
    correct = candidate.get("correct_index")
    language = candidate.get("language")
    return {
        "slug": str(candidate.get("slug", "")).strip().lower(),
        "format": candidate.get("format", ""),
        "category": topic,
        "language": "" if language in (None, "none") else language,
        "difficulty": difficulty_for(candidate.get("rating_guess") or 1500),
        "prompt": candidate.get("prompt", ""),
        "code": candidate.get("code", ""),
        "option_a": options[0],
        "option_b": options[1],
        "option_c": options[2],
        "option_d": options[3],
        "correct": "ABCD"[correct] if isinstance(correct, int) and 0 <= correct < 4 else "",
        "explanation": candidate.get("explanation", ""),
        "time_limit_s": str(candidate.get("time_limit_s") or 30),
        "status": "draft",
    }