"""Rooms: one host, up to 50 players, everyone on the same question at once.

The host runs the room from a big screen (a projector at a club night): they
pick the settings, start the game and watch. They never see an answer before
everyone else. Players join with a code on their phones. The server stays
the referee: it picks the questions, times every answer with its own clock,
and scores the round. Rooms are unrated.

Protocol (JSON messages with a "type"):

  browser -> server
    {"type": "auth", "token": "..."}                 first message, always
    player:
      {"type": "answer", "choice": 0-3 | null, "away_ms": int | null}
      {"type": "team", "team": 0 | 1}                pick a side (team battle, lobby only)
      {"type": "leave"}                              leaving on purpose
    host:
      {"type": "settings", "mode": "ffa" | "teams", "topics": [...],
       "difficulty": "...", "rounds": n}             lobby only
      {"type": "move", "username": "...", "team": 0 | 1}   team battle, lobby only
      {"type": "balance"}                            even the teams out (lobby only)
      {"type": "start"}
      {"type": "kick", "username": "..."}
      {"type": "next"}                               skip the rest of the results pause
      {"type": "end"}                                end the game now

  server -> browser
    room        the whole state, on joining or reconnecting (says whether you're the host)
    players     the player list changed (with scores, places, and in team battle
                each player's team plus the team scores)
    settings    the host changed the settings (lobby)
    starting    the game starts in a few seconds
    round       a question: each player gets their own option order, never the answer;
                time_left_ms is the time remaining (less than the limit after a reconnect)
    locked      your answer is in
    progress    how many players have answered this round
    reveal      the answer, your result and the standings (the host also gets how many
                picked each option)
    game_over   final standings
    kicked      the host removed you
    notice      a message for the host (e.g. "Nobody has joined yet.")
    ping        heartbeat
    error       something went wrong; the socket closes after this

Speed: with 50 people answering in the same second, answers are timed by
this process the moment they arrive, kept in memory, and written to the
database in one go when the round ends. Players who drop out keep their
place and can come back; the game doesn't wait for them.
"""

import asyncio
import logging
from dataclasses import dataclass, field
from uuid import UUID

import asyncpg
from fastapi import WebSocket

from app import game, glicko2, room_rules
from app.events import log_event

logger = logging.getLogger("outcoded.room")

START_DELAY_S = 5
REVEAL_S = 8  # results on screen between rounds (the host can skip ahead)
FINAL_REVEAL_S = 5
HEARTBEAT_S = 10
HOST_GONE_S = 600  # a lobby whose host left closes after this
EMPTY_WAIT_S = 60  # during the game, how long to wait for anyone to be connected


class RoomError(Exception):
    """A reason this person can't join, shown to them as-is."""


@dataclass
class Answer:
    chosen: int | None  # original option index
    response_ms: int
    away_ms: int | None


@dataclass
class RoomPlayer:
    id: UUID
    username: str
    socket: WebSocket | None
    connected: bool = True
    score: int = 0
    last_points: int | None = None  # points from the latest round
    team: int | None = None  # 0 tabs, 1 spaces; None in free-for-all


@dataclass
class Round:
    number: int
    question: asyncpg.Record
    started: float  # event loop time
    limit_s: float  # time limit plus grace
    orders: dict[UUID, list[int]]  # each player's option order
    attempts: dict[UUID, UUID]  # each player's attempt id
    answers: dict[UUID, Answer] = field(default_factory=dict)
    verdicts: dict[UUID, room_rules.Verdict] = field(default_factory=dict)  # filled at the end
    done: asyncio.Event = field(default_factory=asyncio.Event)

    def time_left_ms(self, now: float) -> int:
        return max(0, int((self.started + self.question["time_limit_s"] - now) * 1000))


class Room:
    def __init__(self, row: asyncpg.Record, host_name: str, pool: asyncpg.Pool, grace_ms: int):
        self.id: UUID = row["id"]
        self.code: str = row["code"]
        self.host_id: UUID = row["host_id"]
        self.host_name = host_name
        self.mode: str = row["mode"]
        self.topics: list[str] = list(row["topics"])
        self.difficulty: str = row["difficulty"]
        self.rounds: int = row["rounds"]
        self.pool = pool
        self.grace_ms = grace_ms

        self.status = "lobby"
        self.players: dict[UUID, RoomPlayer] = {}
        self.kicked: set[UUID] = set()
        self.host_socket: WebSocket | None = None
        self.lock = asyncio.Lock()
        self.round: Round | None = None
        self.used: list[UUID] = []  # questions already shown
        self.available = 0  # questions matching the settings
        self.skip = asyncio.Event()  # host pressed "next"
        self.task: asyncio.Task | None = None
        self.heartbeat_task: asyncio.Task | None = None
        self.host_gone_task: asyncio.Task | None = None

    @property
    def loop_time(self) -> float:
        return asyncio.get_running_loop().time()

    # ------------------------------------------------------------------ views
    def standings(self) -> list[dict]:
        places = room_rules.places({p.id: p.score for p in self.players.values()})
        rows = [
            {
                "username": p.username,
                "score": p.score,
                "place": places[p.id],
                "last_points": p.last_points,
                "connected": p.connected,
                "team": p.team,
            }
            for p in self.players.values()
        ]
        return sorted(rows, key=lambda r: (r["place"], r["username"].lower()))

    def team_standings(self) -> list[dict] | None:
        """Team battle: each team's average score. None in free-for-all."""
        if self.mode != "teams":
            return None
        return room_rules.team_scores([(p.team, p.score) for p in self.players.values()])

    def _players_message(self) -> dict:
        return {"type": "players", "players": self.standings(), "teams": self.team_standings()}

    def settings(self) -> dict:
        return {
            "mode": self.mode,
            "topics": self.topics,
            "difficulty": self.difficulty,
            "rounds": self.rounds,
            "available": self.available,
        }

    def snapshot(self, role: str, you: str) -> dict:
        return {
            "type": "room",
            "role": role,
            "you": you,
            "code": self.code,
            "host": self.host_name,
            "status": self.status,
            "settings": self.settings(),
            "players": self.standings(),
            "teams": self.team_standings(),
            "max_players": room_rules.MAX_PLAYERS,
            "round": {"number": self.round.number, "of": self.rounds} if self.round else None,
        }

    def _question_for(self, rnd: Round, order: list[int] | None) -> dict:
        q = rnd.question
        return {
            "format": q["format"],
            "category": q["category"],
            "language": q["language"],
            "difficulty": q["difficulty"],
            "prompt": q["prompt"],
            "code": q["code"],
            "options": game.apply_order(q["options"], order) if order else list(q["options"]),
            "time_limit_s": q["time_limit_s"],
            "rating": q["rating"],
            "rating_deviation": q["rating_deviation"],
        }

    def _round_message(self, rnd: Round, order: list[int] | None) -> dict:
        return {
            "type": "round",
            "round": rnd.number,
            "of": self.rounds,
            "question": self._question_for(rnd, order),
            "time_left_ms": rnd.time_left_ms(self.loop_time),
        }

    def _progress(self) -> dict:
        rnd = self.round
        return {
            "type": "progress",
            "answered": len(rnd.answers) if rnd else 0,
            "total": len(rnd.attempts) if rnd else 0,
        }

    # ------------------------------------------------------------------ sending
    def _sockets(self, host: bool = True) -> list[WebSocket]:
        sockets = [p.socket for p in self.players.values() if p.connected and p.socket]
        if host and self.host_socket:
            sockets.append(self.host_socket)
        return sockets

    async def _broadcast(self, message: dict, host: bool = True) -> None:
        await asyncio.gather(*(_send(s, message) for s in self._sockets(host)))

    # ------------------------------------------------------------------ joining
    async def join(self, user_id: UUID, socket: WebSocket) -> None:
        if user_id == self.host_id:
            await self._join_host(socket)
        else:
            await self._join_player(user_id, socket)

    async def _join_host(self, socket: WebSocket) -> None:
        async with self.lock:
            if self.status in ("finished", "abandoned"):
                raise RoomError("This room is closed.")
            if self.host_socket is not None:
                await _safe_close(self.host_socket)  # newest connection wins
            self.host_socket = socket
            if self.host_gone_task:
                self.host_gone_task.cancel()
                self.host_gone_task = None
            if self.status == "lobby":
                await self._count_available()
            messages = [self.snapshot("host", self.host_name)]
            if self.round and self.status == "playing":
                messages += [self._round_message(self.round, None), self._progress()]
        for m in messages:
            await _send(socket, m)

    async def _join_player(self, user_id: UUID, socket: WebSocket) -> None:
        async with self.lock:
            if self.status in ("finished", "abandoned"):
                raise RoomError("This room is closed.")
            if user_id in self.kicked:
                raise RoomError("The host removed you from this room.")

            player = self.players.get(user_id)
            if player is None:
                if len(self.players) >= room_rules.MAX_PLAYERS:
                    raise RoomError(f"This room is full ({room_rules.MAX_PLAYERS} players).")
                async with self.pool.acquire() as conn:
                    username = await conn.fetchval(
                        "select username from public.profiles where id = $1", user_id
                    )
                    if not username:
                        raise RoomError("Pick a username before joining.")
                    await conn.execute(
                        """
                        insert into public.room_players (room_id, user_id) values ($1, $2)
                        on conflict do nothing
                        """,
                        self.id,
                        user_id,
                    )
                    player = self.players[user_id] = RoomPlayer(user_id, username, socket)
                if self.mode == "teams":
                    player.team = room_rules.smaller_team([p.team for p in self.players.values()])
            else:
                if player.connected and player.socket is not socket:
                    await _safe_close(player.socket)  # newest connection wins
                player.socket = socket
                player.connected = True

            messages = [self.snapshot("player", player.username)]
            rnd = self.round
            if (
                rnd
                and self.status == "playing"
                and user_id in rnd.attempts
                and user_id not in rnd.answers
                and not rnd.done.is_set()
            ):
                # Back mid-question: same question, same order, the clock kept running.
                messages += [self._round_message(rnd, rnd.orders[user_id]), self._progress()]
            players_update = self._players_message()
        for m in messages:
            await _send(socket, m)
        await self._broadcast(players_update)

    async def leave(self, user_id: UUID, socket: WebSocket, on_purpose: bool = False) -> None:
        """A connection closed, or a player left on purpose."""
        async with self.lock:
            if user_id == self.host_id:
                if self.host_socket is socket:
                    self.host_socket = None
                    if self.status == "lobby":
                        self.host_gone_task = asyncio.create_task(self._close_if_host_gone())
                return
            player = self.players.get(user_id)
            if player is None or player.socket is not socket:
                return  # an old tab closing
            if self.status == "lobby":
                del self.players[user_id]
                async with self.pool.acquire() as conn:
                    await conn.execute(
                        "delete from public.room_players where room_id = $1 and user_id = $2",
                        self.id,
                        user_id,
                    )
            else:
                # Keeps their place in the standings, and can come back.
                player.connected = False
                player.socket = None
                self._check_round_done()
            players_update = self._players_message()
        if on_purpose:
            await _safe_close(socket, 1000, "Left the room")
        await self._broadcast(players_update)

    async def _close_if_host_gone(self) -> None:
        await asyncio.sleep(HOST_GONE_S)
        async with self.lock:
            if self.host_socket is not None or self.status != "lobby":
                return
        await self._abandon("The host left, so this room has closed.")

    # ------------------------------------------------------------------ host controls
    async def host_command(self, message: dict) -> None:
        kind = message.get("type")
        if kind == "settings":
            await self._change_settings(message)
        elif kind == "start":
            await self._start()
        elif kind == "kick":
            await self._kick(str(message.get("username", "")))
        elif kind == "move":
            await self._move(str(message.get("username", "")), message.get("team"))
        elif kind == "balance":
            await self._balance()
        elif kind == "next":
            self.skip.set()
        elif kind == "end":
            await self._end_early()

    async def _change_settings(self, message: dict) -> None:
        async with self.lock:
            if self.status != "lobby":
                return
            mode = message.get("mode", self.mode)
            if mode not in ("ffa", "teams"):
                await _send(self.host_socket, {"type": "notice", "message": "Unknown mode."})
                return
            try:
                topics, difficulty, rounds = validate_settings(
                    message.get("topics", self.topics),
                    message.get("difficulty", self.difficulty),
                    message.get("rounds", self.rounds),
                    await self._topic_ids(),
                )
            except ValueError as error:
                await _send(self.host_socket, {"type": "notice", "message": str(error)})
                return
            self.topics, self.difficulty, self.rounds = topics, difficulty, rounds
            if mode != self.mode:
                self.mode = mode
                # Into team battle: everyone gets an even split. Out of it: no teams.
                teams = room_rules.balanced({uid: None for uid in self.players}) if mode == "teams" else {}
                for uid, player in self.players.items():
                    player.team = teams.get(uid)
            async with self.pool.acquire() as conn:
                await conn.execute(
                    """
                    update public.rooms set topics = $2, difficulty = $3, rounds = $4, mode = $5
                    where id = $1
                    """,
                    self.id,
                    topics,
                    difficulty,
                    rounds,
                    mode,
                )
            await self._count_available()
            updates = [{"type": "settings", "settings": self.settings()}, self._players_message()]
        for update in updates:
            await self._broadcast(update)

    # ------------------------------------------------------------------ teams
    async def choose_team(self, user_id: UUID, team: object) -> None:
        """A player picks a side in the lobby."""
        if team not in (0, 1) or isinstance(team, bool):
            return
        async with self.lock:
            player = self.players.get(user_id)
            if self.status != "lobby" or self.mode != "teams" or player is None:
                return
            player.team = team
            update = self._players_message()
        await self._broadcast(update)

    async def _move(self, username: str, team: object) -> None:
        """The host moves someone to the other side."""
        if team not in (0, 1) or isinstance(team, bool):
            return
        async with self.lock:
            player = next((p for p in self.players.values() if p.username.lower() == username.lower()), None)
            if self.status != "lobby" or self.mode != "teams" or player is None:
                return
            player.team = team
            update = self._players_message()
        await self._broadcast(update)

    async def _balance(self) -> None:
        async with self.lock:
            if self.status != "lobby" or self.mode != "teams":
                return
            teams = room_rules.balanced({uid: p.team for uid, p in self.players.items()})
            for uid, team in teams.items():
                self.players[uid].team = team
            update = self._players_message()
        await self._broadcast(update)

    async def _topic_ids(self) -> set[str]:
        async with self.pool.acquire() as conn:
            return {r["id"] for r in await conn.fetch("select id from public.topics")}

    async def _count_available(self) -> None:
        low, high = room_rules.DIFFICULTIES[self.difficulty]
        async with self.pool.acquire() as conn:
            self.available = await conn.fetchval(
                """
                select count(*) from public.questions
                where status = 'active'
                  and (cardinality($1::text[]) = 0 or category = any($1::text[]))
                  and ($2::float8 is null or rating >= $2)
                  and ($3::float8 is null or rating < $3)
                """,
                self.topics,
                low,
                high,
            )

    async def _start(self) -> None:
        async with self.lock:
            if self.status != "lobby":
                return
            if not any(p.connected for p in self.players.values()):
                if self.mode == "teams" and any(
                not any(p.connected and p.team == t for p in self.players.values()) for t in (0, 1)
                ):
                    await _send(
                        self.host_socket,
                        {"type": "notice", "message": "Nobody has joined yet."},
                    )
                return
            if self.mode == "teams" and any(
                not any(p.connected and p.team == t for p in self.players.values()) for t in (0, 1)
            ):
                await _send(
                    self.host_socket,
                    {"type": "notice", "message": "Each team needs at least one player."},
                )
                return
            self.status = "playing"
            async with self.pool.acquire() as conn:
                await conn.execute(
                    "update public.rooms set status = 'playing', started_at = now() where id = $1",
                    self.id,
                )
                await log_event(
                    conn,
                    "room_started",
                    user_id=self.host_id,
                    room_id=str(self.id),
                    players=len(self.players),
                    topics=self.topics,
                    difficulty=self.difficulty,
                    rounds=self.rounds,
                    mode=self.mode,
                )
            self.task = asyncio.create_task(self._run())
            self.heartbeat_task = asyncio.create_task(self._heartbeat())

    async def _kick(self, username: str) -> None:
        async with self.lock:
            player = next((p for p in self.players.values() if p.username.lower() == username.lower()), None)
            if player is None:
                return
            self.kicked.add(player.id)
            del self.players[player.id]
            if self.round:
                self.round.attempts.pop(player.id, None)
                self.round.answers.pop(player.id, None)
                self._check_round_done()
            async with self.pool.acquire() as conn:
                await conn.execute(
                    "delete from public.room_players where room_id = $1 and user_id = $2",
                    self.id,
                    player.id,
                )
            update = self._players_message()
        if player.socket:
            await _send(player.socket, {"type": "kicked", "message": "The host removed you from this room."})
            await _safe_close(player.socket, 4003, "Removed by the host")
        await self._broadcast(update)

    async def _end_early(self) -> None:
        async with self.lock:
            if self.status != "playing":
                return
        if self.task and self.task is not asyncio.current_task():
            self.task.cancel()
        await self._finish(ended_early=True)

    # ------------------------------------------------------------------ answers
    async def handle_answer(self, user_id: UUID, choice: object, away_ms: object = None) -> None:
        if choice is not None and (not isinstance(choice, int) or isinstance(choice, bool)):
            return
        if not isinstance(away_ms, int) or isinstance(away_ms, bool) or not 0 <= away_ms <= 600_000:
            away_ms = None
        async with self.lock:
            rnd = self.round
            player = self.players.get(user_id)
            if rnd is None or rnd.done.is_set() or player is None:
                return
            if user_id not in rnd.attempts or user_id in rnd.answers:
                return  # joined after this question started, or already answered
            response_ms = int((self.loop_time - rnd.started) * 1000)
            chosen = None
            if choice is not None:
                try:
                    chosen = game.to_original_index(choice, rnd.orders[user_id])
                except ValueError:
                    chosen = None
            rnd.answers[user_id] = Answer(chosen, response_ms, away_ms)
            self._check_round_done()
            socket = player.socket
            progress = self._progress()
        await _send(socket, {"type": "locked"})
        await self._broadcast(progress)

    def _check_round_done(self) -> None:
        """Called with the lock held. The round ends early once every connected player has answered."""
        rnd = self.round
        if rnd is None:
            return
        waiting = [
            uid
            for uid in rnd.attempts
            if uid not in rnd.answers and uid in self.players and self.players[uid].connected
        ]
        if not waiting:
            rnd.done.set()

    # ------------------------------------------------------------------ the game
    async def _run(self) -> None:
        try:
            await self._broadcast({"type": "starting", "in": START_DELAY_S})
            await asyncio.sleep(START_DELAY_S)
            note = None
            for number in range(1, self.rounds + 1):
                if not await self._wait_for_players():
                    note = "everyone left"
                    break
                question = await self._pick_question()
                if question is None:
                    note = "ran out of questions"
                    break
                await self._play_round(number, question)
                last = number == self.rounds
                self.skip.clear()
                try:
                    await asyncio.wait_for(self.skip.wait(), FINAL_REVEAL_S if last else REVEAL_S)
                except TimeoutError:
                    pass
            await self._finish(note=note)
        except asyncio.CancelledError:
            raise
        except Exception:
            logger.exception("Room %s crashed", self.code)
            await self._abandon("Something broke on our side. The game has stopped.")

    async def _wait_for_players(self) -> bool:
        """Before each round: is anyone here? Wait a little for someone to come back."""
        deadline = self.loop_time + EMPTY_WAIT_S
        while self.loop_time < deadline:
            if any(p.connected for p in self.players.values()):
                return True
            await asyncio.sleep(1)
        return False

    async def _pick_question(self) -> asyncpg.Record | None:
        """A question matching the settings that hasn't been used yet. If the chosen
        difficulty runs dry, any difficulty in the chosen topics will do."""
        low, high = room_rules.DIFFICULTIES[self.difficulty]
        async with self.pool.acquire() as conn:
            for lo, hi in ((low, high), (None, None)):
                question = await conn.fetchrow(
                    """
                    select id, format, category, language, difficulty, prompt, code, options,
                           correct_index, explanation, time_limit_s, rating, rating_deviation,
                           volatility
                    from public.questions
                    where status = 'active'
                      and (cardinality($1::text[]) = 0 or category = any($1::text[]))
                      and ($2::float8 is null or rating >= $2)
                      and ($3::float8 is null or rating < $3)
                      and not (id = any($4::uuid[]))
                    order by random()
                    limit 1
                    """,
                    self.topics,
                    lo,
                    hi,
                    self.used,
                )
                if question:
                    self.used.append(question["id"])
                    return question
        return None

    async def _play_round(self, number: int, question: asyncpg.Record) -> None:
        async with self.lock:
            playing = [p for p in self.players.values() if p.connected]
            orders = {p.id: game.shuffled_order(len(question["options"])) for p in playing}
            async with self.pool.acquire() as conn:
                # One query for everyone's attempt, however many players there are.
                rows = await conn.fetch(
                    """
                    insert into public.attempts (user_id, question_id, mode, option_order, room_id)
                    select u, $2, 'room', string_to_array(o, ',')::smallint[], $3
                    from unnest($1::uuid[], $4::text[]) as t(u, o)
                    returning id, user_id
                    """,
                    [p.id for p in playing],
                    question["id"],
                    self.id,
                    [",".join(map(str, orders[p.id])) for p in playing],  # "2,0,3,1"
                )
            rnd = Round(
                number=number,
                question=question,
                started=self.loop_time,
                limit_s=question["time_limit_s"] + self.grace_ms / 1000,
                orders=orders,
                attempts={r["user_id"]: r["id"] for r in rows},
            )
            self.round = rnd
            sends = [(p.socket, self._round_message(rnd, orders[p.id])) for p in playing]
            if self.host_socket:
                sends.append((self.host_socket, self._round_message(rnd, None)))
            progress = self._progress()
        await asyncio.gather(*(_send(s, m) for s, m in sends))
        await self._broadcast(progress)

        try:
            await asyncio.wait_for(rnd.done.wait(), timeout=rnd.limit_s + 0.5)
        except TimeoutError:
            pass

        async with self.lock:
            rnd.done.set()  # late answers are ignored from here on
            await self._score_round(rnd)
            reveals = self._reveal_messages(rnd)
        await asyncio.gather(*(_send(s, m) for s, m in reveals))

    async def _score_round(self, rnd: Round) -> None:
        """Called with the lock held: judge every answer, then write the round to the database."""
        q = rnd.question
        end_ms = int((self.loop_time - rnd.started) * 1000)
        verdicts: dict[UUID, room_rules.Verdict] = {}
        away: dict[UUID, int | None] = {}
        for uid in rnd.attempts:
            answer = rnd.answers.get(uid)
            if answer:
                verdicts[uid] = room_rules.judge(
                    answer.chosen, answer.response_ms, q["correct_index"], q["time_limit_s"], self.grace_ms
                )
                away[uid] = answer.away_ms
            else:
                verdicts[uid] = room_rules.judge(
                    None, end_ms, q["correct_index"], q["time_limit_s"], self.grace_ms
                )
                away[uid] = None

        for uid, v in verdicts.items():
            player = self.players.get(uid)
            if player:
                player.score += v.points
                player.last_points = v.points
        for uid, player in self.players.items():
            if uid not in verdicts:
                player.last_points = None  # joined after this question started

        ids = list(verdicts)
        async with self.pool.acquire() as conn, conn.transaction():
            await conn.execute(
                """
                update public.attempts a
                set answered_at = a.shown_at + make_interval(secs => r.ms / 1000.0),
                    chosen_index = r.chosen, is_correct = r.correct, timed_out = r.timed_out,
                    response_ms = r.ms, points = r.points, away_ms = r.away
                from unnest($1::uuid[], $2::int[], $3::bool[], $4::bool[], $5::int[], $6::int[], $7::int[])
                     as r(id, chosen, correct, timed_out, ms, points, away)
                where a.id = r.id
                """,
                [rnd.attempts[u] for u in ids],
                [verdicts[u].chosen for u in ids],
                [verdicts[u].correct for u in ids],
                [verdicts[u].timed_out for u in ids],
                [verdicts[u].response_ms for u in ids],
                [verdicts[u].points for u in ids],
                [away[u] for u in ids],
            )
            before, after = await self._calibrate(conn, rnd, verdicts)
            await conn.executemany(
                """
                insert into public.events (event_type, user_id, attempt_id, question_id, properties)
                values ('answer_submitted', $1, $2, $3, $4)
                """,
                [
                    (
                        u,
                        rnd.attempts[u],
                        q["id"],
                        {
                            "mode": "room",
                            "room_id": str(self.id),
                            "round": rnd.number,
                            "correct": verdicts[u].correct,
                            "timed_out": verdicts[u].timed_out,
                            "response_ms": verdicts[u].response_ms,
                            "points": verdicts[u].points,
                            "answered": u in rnd.answers,
                            "question_rating_before": before,
                            "question_rating_after": after,
                        },
                    )
                    for u in ids
                ],
            )
        rnd.verdicts = verdicts

    async def _calibrate(
        self, conn: asyncpg.Connection, rnd: Round, verdicts: dict[UUID, room_rules.Verdict]
    ) -> tuple[float | None, float | None]:
        """The whole round is one Glicko-2 rating period for the question: every player who
        actually answered (or ran out of time while connected) is one game."""
        counted = [
            uid
            for uid in verdicts
            if uid in rnd.answers or (uid in self.players and self.players[uid].connected)
        ]
        if not counted:
            return None, None
        q = await conn.fetchrow(
            "select rating, rating_deviation, volatility from public.questions where id = $1 for update",
            rnd.question["id"],
        )
        ratings = {
            r["id"]: glicko2.Rating(r["rating"], r["rating_deviation"])
            for r in await conn.fetch(
                "select id, rating, rating_deviation from public.profiles where id = any($1::uuid[])",
                counted,
            )
        }
        before = glicko2.Rating(q["rating"], q["rating_deviation"], q["volatility"])
        after = glicko2.question_after_answers(
            before, [(ratings.get(uid, glicko2.Rating()), verdicts[uid].correct) for uid in counted]
        )
        await conn.execute(
            "update public.questions set rating = $2, rating_deviation = $3, volatility = $4 where id = $1",
            rnd.question["id"],
            after.rating,
            after.rd,
            after.volatility,
        )
        return before.rating, after.rating

    def _reveal_messages(self, rnd: Round) -> list[tuple[WebSocket, dict]]:
        q = rnd.question
        verdicts = rnd.verdicts
        standings = self.standings()
        last = rnd.number == self.rounds
        common = {
            "type": "reveal",
            "round": rnd.number,
            "of": self.rounds,
            "explanation": q["explanation"],
            "standings": standings,
            "teams": self.team_standings(),
            "next_in": FINAL_REVEAL_S if last else REVEAL_S,
        }
        places = {row["username"]: row["place"] for row in standings}
        messages = []
        for uid, player in self.players.items():
            if not (player.connected and player.socket):
                continue
            v = verdicts.get(uid)
            order = rnd.orders.get(uid)
            messages.append(
                (
                    player.socket,
                    {
                        **common,
                        # Where the right answer was on *this* player's screen.
                        "correct_choice": game.to_displayed_index(q["correct_index"], order)
                        if order
                        else None,
                        "you": None
                        if v is None
                        else {
                            "correct": v.correct,
                            "timed_out": v.timed_out,
                            "response_ms": v.response_ms,
                            "points": v.points,
                        },
                        "score": player.score,
                        "place": places.get(player.username),
                    },
                )
            )
        if self.host_socket:
            messages.append(
                (
                    self.host_socket,
                    {
                        **common,
                        "correct_choice": q["correct_index"],  # the host sees the original order
                        "picks": room_rules.distribution(
                            [v.chosen for v in verdicts.values()], len(q["options"])
                        ),
                        "answered": sum(1 for v in verdicts.values() if v.chosen is not None),
                        "total": len(verdicts),
                    },
                )
            )
        return messages

    async def _heartbeat(self) -> None:
        while True:
            await asyncio.sleep(HEARTBEAT_S)
            await self._broadcast({"type": "ping"})

    # ------------------------------------------------------------------ ending
    def _stop_background_tasks(self) -> None:
        for task in (self.heartbeat_task, self.host_gone_task):
            if task and task is not asyncio.current_task():
                task.cancel()

    async def _finish(self, note: str | None = None, ended_early: bool = False) -> None:
        async with self.lock:
            if self.status != "playing":
                return
            self.status = "finished"
            self._stop_background_tasks()
            if ended_early and self.round and not self.round.done.is_set():
                self.round.done.set()  # the unfinished question simply doesn't count
            standings = self.standings()
            places = room_rules.places({p.id: p.score for p in self.players.values()})
            async with self.pool.acquire() as conn, conn.transaction():
                await conn.execute(
                    "update public.rooms set status = 'finished', finished_at = now() where id = $1",
                    self.id,
                )
                await conn.execute(
                    """
                    update public.room_players rp
                    set score = r.score, place = r.place, team = r.team
                    from unnest($2::uuid[], $3::int[], $4::int[], $5::int[])
                         as r(user_id, score, place, team)
                    where rp.room_id = $1 and rp.user_id = r.user_id
                    """,
                    self.id,
                    list(places),
                    [self.players[u].score for u in places],
                    list(places.values()),
                    [self.players[u].team for u in places],
                )
                await log_event(
                    conn,
                    "room_finished",
                    user_id=self.host_id,
                    room_id=str(self.id),
                    players=len(self.players),
                    rounds_played=self.round.number if self.round else 0,
                    ended_early=ended_early,
                    note=note,
                    mode=self.mode,
                    teams=self.team_standings(),
                )
            message = {
                "type": "game_over",
                "standings": standings,
                "teams": self.team_standings(),
                "rounds_played": self.round.number if self.round else 0,
                "of": self.rounds,
                "ended_early": ended_early,
                "note": note,
            }
        await self._broadcast(message)
        registry.forget(self.code)

    async def _abandon(self, message: str) -> None:
        async with self.lock:
            if self.status in ("finished", "abandoned"):
                return
            self.status = "abandoned"
            self._stop_background_tasks()
            async with self.pool.acquire() as conn:
                await conn.execute(
                    "update public.rooms set status = 'abandoned', finished_at = now() where id = $1",
                    self.id,
                )
        await self._broadcast({"type": "error", "message": message})
        registry.forget(self.code)


def validate_settings(
    topics: object, difficulty: object, rounds: object, known_topics: set[str]
) -> tuple[list[str], str, int]:
    """Check room settings from the host. Raises ValueError with a readable message."""
    if not isinstance(topics, list) or not all(isinstance(t, str) for t in topics):
        raise ValueError("Topics must be a list.")
    unknown = sorted(set(topics) - known_topics)
    if unknown:
        raise ValueError(f"Unknown topics: {', '.join(unknown)}")
    if difficulty not in room_rules.DIFFICULTIES:
        raise ValueError("Difficulty must be easy, medium, hard or any.")
    if not isinstance(rounds, int) or isinstance(rounds, bool):
        raise ValueError("Rounds must be a number.")
    if not room_rules.MIN_ROUNDS <= rounds <= room_rules.MAX_ROUNDS:
        raise ValueError(f"Rounds must be between {room_rules.MIN_ROUNDS} and {room_rules.MAX_ROUNDS}.")
    return sorted(set(topics)), str(difficulty), rounds


async def _send(socket: WebSocket | None, message: dict) -> None:
    if socket is None:
        return
    try:
        await socket.send_json(message)
    except Exception:
        pass  # the connection dropped; leave() deals with that


async def _safe_close(
    socket: WebSocket | None, code: int = 4000, reason: str = "Opened in another tab"
) -> None:
    if socket is None:
        return
    try:
        await socket.close(code=code, reason=reason)
    except Exception:
        pass


class RoomRegistry:
    """Every room currently open on this server."""

    def __init__(self):
        self.rooms: dict[str, Room] = {}
        self.lock = asyncio.Lock()

    async def get(self, code: str, pool: asyncpg.Pool, grace_ms: int) -> Room | None:
        async with self.lock:
            room = self.rooms.get(code)
            if room is None:
                # Only a lobby can be reopened (e.g. after a server restart); a game in
                # progress lives in memory, so it can't be picked up again.
                async with pool.acquire() as conn:
                    row = await conn.fetchrow(
                        """
                        select r.id, r.code, r.host_id, r.mode, r.topics, r.difficulty, r.rounds,
                               p.username as host_name
                        from public.rooms r join public.profiles p on p.id = r.host_id
                        where r.code = $1 and r.status = 'lobby'
                        """,
                        code,
                    )
                if row is None:
                    return None
                room = Room(row, row["host_name"], pool, grace_ms)
                self.rooms[code] = room
            return room

    def forget(self, code: str) -> None:
        self.rooms.pop(code, None)


registry = RoomRegistry()