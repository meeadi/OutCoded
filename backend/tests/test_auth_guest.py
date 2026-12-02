from uuid import uuid4

from app.auth import user_from_claims


def test_guests_are_recognised_from_the_token():
    uid = str(uuid4())
    assert user_from_claims({"sub": uid, "is_anonymous": True}).guest
    assert not user_from_claims({"sub": uid, "is_anonymous": False, "email": "a@b.c"}).guest
    assert not user_from_claims({"sub": uid}).guest  # older tokens have no claim at all
    assert user_from_claims({"sub": uid, "email": ""}).email is None  # guests have an empty email