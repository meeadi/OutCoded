from app.topic_stats import MIN_ANSWERS, skill, strongest_and_weakest


def test_no_skill_until_enough_answers():
    assert skill(MIN_ANSWERS - 1, MIN_ANSWERS - 1, 1500) is None
    assert skill(MIN_ANSWERS, 3, 1500) is not None


def test_half_right_is_the_average_question_rating():
    assert skill(10, 5, 1500) == 1500


def test_harder_questions_count_for_more_than_accuracy():
    # 60% on hard questions beats 90% on easy ones.
    assert skill(20, 12, 1750) > skill(20, 18, 1250)


def test_small_samples_are_pulled_towards_the_middle():
    perfect_small = skill(5, 5, 1500) - 1500
    perfect_big = skill(50, 50, 1500) - 1500
    assert 0 < perfect_small < perfect_big <= 400


def test_skill_stays_in_a_sane_range():
    assert skill(100, 100, 2500) == 2600
    assert skill(100, 0, 700) == 600


def test_strongest_and_weakest_need_two_rated_topics():
    assert strongest_and_weakest({"sql": 1600, "python": None}) == (None, None)
    assert strongest_and_weakest({"sql": 1600, "python": 1400, "web": None}) == ("sql", "python")