import pytest

from app import glicko2, room_rules
from app.room import validate_settings


def test_points_reward_right_and_fast():
    assert room_rules.points(False, 1000, 20) == 0
    assert room_rules.points(True, 0, 20) == 1000
    assert room_rules.points(True, 10_000, 20) == 750  # halfway through: half the bonus
    assert room_rules.points(True, 25_000, 20) == 500  # inside the grace period: no bonus left


def test_judge_uses_the_servers_time():
    on_time = room_rules.judge(2, 5_000, correct_index=2, time_limit_s=20, grace_ms=1500)
    assert on_time.correct and not on_time.timed_out and on_time.points > 500
    too_late = room_rules.judge(2, 22_000, correct_index=2, time_limit_s=20, grace_ms=1500)
    assert too_late.timed_out and not too_late.correct and too_late.points == 0
    wrong = room_rules.judge(1, 5_000, correct_index=2, time_limit_s=20, grace_ms=1500)
    assert not wrong.correct and not wrong.timed_out
    nothing = room_rules.judge(None, 5_000, correct_index=2, time_limit_s=20, grace_ms=1500)
    assert nothing.timed_out


def test_equal_scores_share_a_place():
    places = room_rules.places({"a": 900, "b": 700, "c": 700, "d": 400})
    assert places == {"a": 1, "b": 2, "c": 2, "d": 4}


def test_distribution_counts_picks_per_option():
    assert room_rules.distribution([0, 2, 2, None, 3], 4) == [1, 0, 2, 1]


def test_settings_are_checked():
    known = {"python", "sql"}
    assert validate_settings(["sql", "python", "sql"], "easy", 10, known) == (["python", "sql"], "easy", 10)
    with pytest.raises(ValueError, match="Unknown topics"):
        validate_settings(["cobol"], "any", 10, known)
    with pytest.raises(ValueError, match="Difficulty"):
        validate_settings([], "brutal", 10, known)
    with pytest.raises(ValueError, match="between"):
        validate_settings([], "any", 100, known)
    with pytest.raises(ValueError, match="number"):
        validate_settings([], "any", True, known)


def test_a_round_calibrates_a_question_like_many_single_answers():
    question = glicko2.Rating(1500, 200)
    player = glicko2.Rating(1500, 100)
    # Most of the room got it wrong: the question is harder than it looked.
    after = glicko2.question_after_answers(question, [(player, False)] * 8 + [(player, True)] * 2)
    assert after.rating > 1500 and after.rd < 200
    # One answer through the batch function is the same as the single-answer one.
    assert glicko2.question_after_answers(question, [(player, True)]) == glicko2.question_after_answer(
        question, player, True
    )



def test_newcomers_join_the_smaller_team():
    assert room_rules.smaller_team([]) == 0
    assert room_rules.smaller_team([0, 0, 1]) == 1
    assert room_rules.smaller_team([0, 1]) == 0  # a tie goes to tabs


def test_balancing_moves_the_fewest_and_latest_players():
    teams = {"a": 0, "b": 0, "c": 0, "d": 0, "e": 1}
    result = room_rules.balanced(teams)
    assert sorted(result.values()).count(0) in (2, 3)
    assert result["a"] == 0 and result["b"] == 0  # the earliest stay put
    assert result["d"] == 1  # the latest of the big team moved
    assert room_rules.balanced({"a": None, "b": None, "c": None}) == {"a": 0, "b": 1, "c": 0}


def test_team_score_is_the_average_per_member():
    rows = room_rules.team_scores([(0, 900), (0, 700), (1, 1000), (1, 300), (1, 200)])
    tabs, spaces = rows
    assert tabs["score"] == 800 and tabs["members"] == 2 and tabs["place"] == 1
    assert spaces["score"] == 500 and spaces["total"] == 1500 and spaces["place"] == 2
    tie = room_rules.team_scores([(0, 500), (1, 500)])
    assert tie[0]["place"] == tie[1]["place"] == 1
    empty = room_rules.team_scores([(0, 500)])
    assert empty[1]["score"] == 0 and empty[1]["members"] == 0