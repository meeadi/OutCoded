"""Rooms: host one for a club night, or join one with a code."""

import logging

import asyncpg
from fastapi import APIRouter, Depends, HTTPException, WebSocket, WebSocketDisconnect, status
from pydantic import BaseModel, Field

from app import room_rules
from app.auth import CurrentUser, get_current_user
from app.codes import new_code
from app.config import get_settings
from app.db import ensure_profile, get_conn
from app.events import log_event
from app.room import RoomError, registry, validate_settings
from app.routers.matches import _authenticate, _reject

router = APIRouter(tags=["rooms"])
logger = logging.getLogger("outcoded.rooms")


class RoomSettings(BaseModel):
    topics: list[str] = Field(default_factory=list, max_length=20)  # empty = every topic
    difficulty: str = "any"  # easy / medium / hard / any
    rounds: int = 10


class RoomCreated(BaseModel):
    code: str


class RoomInfo(BaseModel):
    code: str
    host: str
    status: str  # lobby / playing / finished / abandoned
    players: int
    max_players: int


@router.post("/rooms", response_model=RoomCreated, status_code=status.HTTP_201_CREATED)
async def create_room(
    body: RoomSettings | None = None,
    user: CurrentUser = Depends(get_current_user),
    conn: asyncpg.Connection = Depends(get_conn),
) -> RoomCreated:
    """Open a room. The person who creates it is the host: they run it, they don't play."""
    body = body or RoomSettings()
    await ensure_profile(conn, user.id)
    username = await conn.fetchval("select username from public.profiles where id = $1", user.id)
    if not username:
        raise HTTPException(status.HTTP_409_CONFLICT, "Pick a username first.")

    known = {r["id"] for r in await conn.fetch("select id from public.topics")}
    try:
        topics, difficulty, rounds = validate_settings(body.topics, body.difficulty, body.rounds, known)
    except ValueError as error:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, str(error)) from None

    for _ in range(5):  # a clash between random codes is very unlikely, but possible
        code = new_code()
        try:
            await conn.execute(
                """
                insert into public.rooms (code, host_id, topics, difficulty, rounds)
                values ($1, $2, $3, $4, $5)
                """,
                code,
                user.id,
                topics,
                difficulty,
                rounds,
            )
            await log_event(conn, "room_created", user_id=user.id, code=code)
            return RoomCreated(code=code)
        except asyncpg.UniqueViolationError:
            continue
    raise HTTPException(status.HTTP_503_SERVICE_UNAVAILABLE, "Couldn't create a room, try again.")


@router.get("/rooms/{code}", response_model=RoomInfo)
async def room_info(
    code: str,
    _user: CurrentUser = Depends(get_current_user),
    conn: asyncpg.Connection = Depends(get_conn),
) -> RoomInfo:
    """What the join screen shows before connecting."""
    row = await conn.fetchrow(
        """
        select r.code, p.username as host, r.status,
               (select count(*) from public.room_players rp where rp.room_id = r.id) as players
        from public.rooms r join public.profiles p on p.id = r.host_id
        where r.code = $1
        """,
        code.lower(),
    )
    if row is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "No room with that code.")
    return RoomInfo(**dict(row), max_players=room_rules.MAX_PLAYERS)


@router.websocket("/ws/rooms/{code}")
async def room_socket(websocket: WebSocket, code: str) -> None:
    await websocket.accept()
    user = await _authenticate(websocket)
    if user is None:
        return
    user_id = user.id

    try:
        room = await registry.get(code.lower(), websocket.app.state.pool, get_settings().answer_grace_ms)
        if room is None:
            await _reject(websocket, "This room doesn't exist or has already finished.", 4004)
            return
        await room.join(user_id, websocket)
    except RoomError as error:
        await _reject(websocket, str(error), 4003)
        return
    except Exception:
        logger.exception("Couldn't join room %s", code)
        await _reject(websocket, "Something went wrong on our side. Try again.", 1011)
        return

    is_host = user_id == room.host_id
    try:
        while True:
            try:
                message = await websocket.receive_json()
            except ValueError:
                continue  # not valid JSON; ignore it
            if not isinstance(message, dict):
                continue
            kind = message.get("type")
            if is_host:
                await room.host_command(message)
            elif kind == "answer":
                await room.handle_answer(user_id, message.get("choice"), message.get("away_ms"))
            elif kind == "team":
                await room.choose_team(user_id, message.get("team"))
            elif kind == "leave":
                await room.leave(user_id, websocket, on_purpose=True)
                return
    except WebSocketDisconnect:
        pass
    except Exception:
        logger.exception("Room connection failed (%s)", code)
    finally:
        await room.leave(user_id, websocket)