-- ---------------------------------------------------------------------
-- 010: "Why was I wrong?" (Phase 3, step 15)
--
-- After a wrong answer in practice, a player can ask Claude (Haiku) why
-- their pick was tempting and where the thinking slips. Explanations are
-- cached per question and wrong option, so the next player making the same
-- mistake gets the stored one, and every request is logged.
-- ---------------------------------------------------------------------

-- One explanation per question and wrong option (an index into options,
-- in their original order, like attempts.chosen_index).
create table public.mistake_explanations (
    question_id  uuid not null references public.questions (id) on delete cascade,
    chosen_index smallint not null,
    text         text not null,
    model        text not null,
    created_at   timestamptz not null default now(),
    primary key (question_id, chosen_index)
);

-- Every request: who asked, about which answer, and what it cost.
-- One row per attempt: asking again about the same answer is free.
create table public.explanation_requests (
    id            bigint generated always as identity primary key,
    user_id       uuid not null references public.profiles (id) on delete cascade,
    attempt_id    uuid not null unique references public.attempts (id) on delete cascade,
    question_id   uuid not null references public.questions (id) on delete cascade,
    chosen_index  smallint not null,
    cached        boolean not null,  -- served from the cache, no Claude call
    model         text,
    input_tokens  integer,
    output_tokens integer,
    cost_usd      double precision not null default 0,
    created_at    timestamptz not null default now()
);

-- For the daily cap: a player's requests in the last 24 hours.
create index explanation_requests_user_idx on public.explanation_requests (user_id, created_at desc);
-- For the overall budget: everything in the last 24 hours.
create index explanation_requests_created_idx on public.explanation_requests (created_at desc);

-- When a question's wording or answers change, its cached explanations are out of date.
create function public.forget_mistake_explanations() returns trigger
language plpgsql as $$
begin
    delete from public.mistake_explanations where question_id = new.id;
    return new;
end;
$$;

create trigger questions_forget_mistake_explanations
    after update of prompt, code, options, correct_index, explanation on public.questions
    for each row
    when (old.prompt is distinct from new.prompt
          or old.code is distinct from new.code
          or old.options is distinct from new.options
          or old.correct_index is distinct from new.correct_index
          or old.explanation is distinct from new.explanation)
    execute function public.forget_mistake_explanations();

-- Only the backend (service connection) can read or write these.
alter table public.mistake_explanations enable row level security;
alter table public.explanation_requests enable row level security;
revoke all on public.mistake_explanations from anon, authenticated;
revoke all on public.explanation_requests from anon, authenticated;