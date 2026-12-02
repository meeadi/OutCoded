-- =====================================================================
-- OutCoded: rooms. One host, up to 50 players, everyone gets the same
-- question at the same time. Unrated. Run once in the SQL Editor:
-- dev first, then production.
-- =====================================================================

create table public.rooms (
    id          uuid primary key default gen_random_uuid(),
    code        text not null unique,                    -- short join code
    host_id     uuid not null references public.profiles (id) on delete cascade,
    mode        text not null default 'ffa'
                check (mode in ('ffa', 'teams')),         -- free-for-all or team battle
    topics      text[] not null default '{}',            -- empty = every topic
    difficulty  text not null default 'any'
                check (difficulty in ('easy', 'medium', 'hard', 'any')),
    rounds      smallint not null default 10
                check (rounds between 3 and 30),
    status      text not null default 'lobby'
                check (status in ('lobby', 'playing', 'finished', 'abandoned')),
    created_at  timestamptz not null default now(),
    started_at  timestamptz,
    finished_at timestamptz
);

create index rooms_host_idx on public.rooms (host_id, created_at desc);

-- Everyone who played in a room, with their final score and place.
create table public.room_players (
    room_id   uuid not null references public.rooms (id) on delete cascade,
    user_id   uuid not null references public.profiles (id) on delete cascade,
    team      smallint check (team in (0, 1)),          -- team battle only
    score     integer not null default 0,
    place     smallint,                                -- 1 = winner; null until the end
    joined_at timestamptz not null default now(),
    primary key (room_id, user_id)
);

create index room_players_user_idx on public.room_players (user_id);

-- Room answers are normal attempts, linked to their room.
alter table public.attempts
    drop constraint attempts_mode_check,
    add constraint attempts_mode_check check (mode in ('solo', 'match', 'room')),
    add column room_id uuid references public.rooms (id) on delete cascade;

create index attempts_room_idx on public.attempts (room_id) where room_id is not null;

-- Same rule as everything else: only the backend touches these.
alter table public.rooms enable row level security;
alter table public.room_players enable row level security;
revoke all on public.rooms from anon, authenticated;
revoke all on public.room_players from anon, authenticated;