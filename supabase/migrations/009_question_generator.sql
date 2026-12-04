-- ---------------------------------------------------------------------
-- 009: AI question generator (Phase 3, step 14)
--
-- scripts/generate_questions.py writes AI-made questions as drafts. They
-- only reach players after you approve them in the dashboard's Review tab
-- (every query that serves questions already asks for status = 'active').
-- ---------------------------------------------------------------------

-- Where a question came from: your CSV files, or the generator.
alter table public.questions
    add column source text not null default 'csv'
    check (source in ('csv', 'ai'));

-- What the generator found out: the sandbox's real output, any lookalike
-- questions, the model used. Shown in the review queue.
alter table public.questions
    add column ai_meta jsonb;

-- The model's guess at the question's rating, kept apart from the real,
-- calibrated rating so step 16 can compare the two.
alter table public.questions
    add column ai_rating_guess double precision;

-- A fingerprint of the question's meaning (384 numbers), for catching
-- duplicates. Compared in Python; at a few thousand questions that's instant.
alter table public.questions
    add column embedding real[];

-- Drafts waiting for review, newest first.
create index questions_drafts_idx on public.questions (created_at desc)
    where status = 'draft';