# OutCoded

![CI](https://github.com/meeadi/OutCoded/actions/workflows/ci.yml/badge.svg)

**Chess.com for coding puzzles.** Read a short snippet, predict what it does, beat the clock. Play solo, head-to-head, or with a whole room, and get a rating that means something.

**▶ Play it at [outcoded.de](https://outcoded.de)**: no sign-up needed, guests can jump straight in.

Built solo from October 2026 with React + TypeScript, FastAPI, Postgres (Supabase) and the Claude API. The UI is minimal and keyboard-first, inspired by Monkeytype, with 23 themes, some of which react to how you're playing.

## What you can do

- **Practice** in five modes: *rush* (10 against the clock), *blitz* (60 seconds), *survival* (until your first mistake), *zen* (no timer) and *review* (your past mistakes, until they stick). Pick topics and a difficulty relative to your own rating.
- **"Why was I wrong?"**: after a wrong answer, Claude explains why *your* pick was tempting and where the thinking slips.
- **Code-Off**: live 1v1 matches over WebSockets. Send a friend a link or QR code for a casual game, or join the queue for a ranked one.
- **Rooms**: host a game for a class, club or meetup. Players join with a code or QR code; the host's screen runs the show. Free-for-all or team battle.
- **Ratings, leaderboard and player pages**, with rating history and per-topic strengths.
- **23 themes**: ten calm ones, and thirteen that react to right answers, mistakes, streaks and wins (an arcade, a thunderstorm, a chalkboard, origami cranes…). Effects switch off with one click.

## The one rule

**The server is the referee.** The browser never receives the correct answer before the reveal. The server times every answer with the database clock and decides what counts. Each player gets their own shuffle of the options, so "it's B" can't be passed around. The database enforces this too: signed-in users can't read the answer keys or other players' attempts, and can't change ratings.

## The interesting parts

- **Glicko-2 ratings**, implemented from Glickman's paper, for players *and* questions. Every answer counts as a mini rated game between the player and the question, so difficulty comes from real results rather than my guess.
- **AI question generator** (Claude Sonnet). Every generated "what does this print?" question is run in a **locked-down Docker container** (no network, read-only, not root, memory/CPU/process limits, a kill timer) for Python, JavaScript and PostgreSQL, and kept only if the real output matches the AI's answer. **Embeddings** catch near-duplicates of existing questions, and everything lands in a **human review queue** before players see it.
- **Grounded AI explanations** (Claude Haiku): the model gets the question, the checked answer, the player's pick and the sandbox's real output, and is told never to contradict the key. Cached per mistake, capped per player and per day, and every request is logged with its cost.
- **Cheat flags**: statistical detectors (superhuman speed, overperformance, robotic timing, tab switching), tuned on simulated players so that honest players are rarely flagged. Flags go to a human; nobody is banned automatically.
- **Analytics dashboard** (Streamlit): activity, retention cohorts, question health, the AI review queue and cheat-flag review.

## How it fits together

```mermaid
flowchart LR
    browser["Browser<br/>React + TypeScript<br/>outcoded.de (Vercel)"]
    api["FastAPI<br/>api.outcoded.de (Render, Docker)"]
    db[("Postgres<br/>Supabase")]
    auth["Supabase Auth"]
    haiku["Claude Haiku"]
    browser -- "REST + WebSockets" --> api
    browser -- "sign in" --> auth
    api -- "checks tokens (JWKS)" --> auth
    api --> db
    api -- "why was I wrong?" --> haiku

    subgraph local["On my machine"]
        gen["Question generator<br/>Claude Sonnet"] --> sandbox["Docker sandbox"]
        dash["Streamlit dashboard"]
    end
    gen -- "drafts" --> db
    dash --> db
```

## Project layout

```
OutCoded/
├── supabase/migrations/      run in order in the Supabase SQL Editor (never edit one that's been run)
├── backend/
│   ├── app/                  the API
│   │   ├── main.py               FastAPI app
│   │   ├── auth.py               verifies Supabase sign-in tokens (JWKS)
│   │   ├── game.py, scoring.py   game rules: shuffling, timing, points; scoring an answer
│   │   ├── glicko2.py, ratings.py
│   │   ├── match_room.py         one live Code-Off
│   │   ├── matchmaking.py        the ranked queue
│   │   ├── room.py, room_rules.py   hosted rooms
│   │   ├── practice.py           practice modes and difficulty presets
│   │   ├── explain.py            "why was I wrong?"
│   │   ├── cheat_detection.py
│   │   └── routers/              solo, explain, matches, rooms, profiles, leaderboard
│   ├── generator/            AI question generator: Claude, Docker sandbox, answer checks, embeddings
│   ├── dashboard/            Streamlit analytics dashboard
│   ├── data/questions.csv    the hand-written question bank
│   ├── scripts/              import, generate, promote and count questions; reports; cheat scan
│   └── tests/                pytest
└── frontend/                 React 19 + TypeScript + Vite
    └── src/
        ├── components/
        ├── hooks/
        └── lib/              api, effects, themes, ratings, practice settings
```

## Running it locally

### 1. Supabase

1. Create a project at [supabase.com](https://supabase.com) and save the database password somewhere safe.
2. Go to **Project Settings → JWT Keys** and make sure the current key is asymmetric (ECC or RSA). The API refuses tokens signed with the legacy shared secret.
3. In **SQL Editor**, run each file in `supabase/migrations/`, in order.

### 2. Backend

You need Python 3.12 or newer.

```bash
cd backend
python -m venv .venv
source .venv/bin/activate          # Windows: .venv\Scripts\activate
pip install -r requirements-dev.txt
cp .env.example .env
```

Fill in `.env`. The comments in `.env.example` say where to find each value. Then:

```bash
python scripts/import_questions.py
uvicorn app.main:app --reload
```

http://localhost:8000/health should return `{"status":"ok"}`. The interactive API docs are at http://localhost:8000/docs.

### 3. Frontend

```bash
cd frontend
npm install
```

Create `frontend/.env.local`:

```
VITE_SUPABASE_URL=https://your-project-ref.supabase.co
VITE_SUPABASE_PUBLISHABLE_KEY=sb_publishable_...
# VITE_API_URL=http://localhost:8000   (this is the default)
```

Only put public values in `VITE_` variables, because they end up in the browser. Secret keys and the database password never belong here.

```bash
npm run dev
```

Open http://localhost:5173.

### 4. Checks

The same ones CI runs on every push:

```bash
cd backend && ruff check . && pytest
cd frontend && npm run lint && npm run build
```

The Docker sandbox has its own tests, which need Docker running: `OUTCODED_DOCKER_TESTS=1 pytest tests/test_sandbox.py`.

## API

| Endpoint | What it does |
|---|---|
| `GET /health` | Checks the database connection |
| `GET /me`, `PUT /me/username` | Your profile; claim a username |
| `GET /solo/topics` | Topics, with question counts for each difficulty preset |
| `POST /solo/next` | Serves a question with shuffled options and no answer |
| `POST /solo/answer` | Scores the answer with server time, then reveals the solution |
| `POST /solo/explain` | "Why was I wrong?" for a wrong practice answer |
| `POST /matches`, `GET /matches/{code}` | Create a friend match; match info |
| `WS /ws/matches/{code}` | Play a Code-Off |
| `WS /ws/queue` | The ranked queue |
| `POST /rooms`, `GET /rooms/{code}` | Host a room; room info |
| `WS /ws/rooms/{code}` | Play in (or host) a room |
| `GET /leaderboard` | Top players (after 5 ranked matches) |
| `GET /players/{username}` | A public profile with rating history |

Every serve and answer also writes a row to the `events` table, the raw material for analytics.

## Ratings

- **Players** start at 1500 with a rating deviation (RD) of 350. Only queue matches are rated; friend links and rooms stay casual. A rating shows `?` while its RD is above 110.
- **Questions** start at 1300, 1500 or 1700 depending on their easy/medium/hard label, with an RD of 200, and move with every answer. `python scripts/question_report.py` lists questions whose label doesn't match how players actually do.

## Questions: written by hand, or generated and reviewed

**By hand:** questions live in `backend/data/questions.csv`. Check the file with `python scripts/import_questions.py --dry-run`, then import it. A broken row rejects the whole import, and re-importing never resets a calibrated rating.

| Column | Notes |
|---|---|
| `slug` | Unique ID like `py-late-binding`. Never change it after importing; it's how updates are matched. |
| `format` | `predict_output`, `spot_bug` or `quickfire` |
| `category` | `python`, `javascript`, `sql`, `dsa`, `git-linux`, `web` or `security` |
| `language` | Language for syntax highlighting, or empty |
| `difficulty` | `easy`, `medium` or `hard` |
| `prompt`, `code` | The question and an optional snippet. Indentation is kept exactly. |
| `option_a` … `option_d` | At least A and B, filled in order |
| `correct` | `A`, `B`, `C` or `D` |
| `explanation` | Shown after answering. Explain *why*. |
| `time_limit_s` | 5 to 300, default 30 |
| `status` | `active`, `draft` or `retired`. Retire questions instead of deleting them. |

**Generated:** with Docker running and `ANTHROPIC_API_KEY` in `backend/.env`:

```bash
pip install -r requirements-generator.txt
python scripts/generate_questions.py python --count 5 --dry-run   # check and show, save nothing
python scripts/generate_questions.py sql --count 5                # save as drafts
streamlit run dashboard/app.py                                    # approve them in the Review tab
python scripts/promote_questions.py --dry-run                     # then copy approved ones to production
```

## Cheat flags

`python scripts/detect_cheating.py` scans recent answers (`--days 30` by default) and records flags in the `cheat_flags` table:

| Flag | What it looks for |
|---|---|
| `superhuman_speed` | Right answers faster than the question could be read, counting first attempts only |
| `overperformance` | Playing far above your rating, by more than luck and rating uncertainty can explain |
| `robotic_timing` | Answer times too steady to be human |
| `tab_switching` | Repeatedly leaving the tab, then coming back with the right answer |

Flags are for a human to review, never automatic bans. Set a flag's `status` to `dismissed` or `confirmed`; re-running the script updates the evidence but keeps your decision.

## Analytics dashboard

```bash
cd backend
pip install -r requirements-dashboard.txt
streamlit run dashboard/app.py
```

It connects with `DATABASE_URL`, which can read everything, so run it on your own machine only; never deploy it publicly.

- **Overview**: active players, answers by mode, and when people play
- **Retention**: next-day and within-a-week return rates, plus weekly cohorts
- **Questions**: real difficulty vs label, time-limit advice, the favourite wrong answer, a warning when a wrong option beats the right one, and "why was I wrong?" usage and cost
- **Review**: the AI-generated drafts, with the sandbox's verdict and any lookalike questions
- **Cheat flags**: evidence, the player's recent answers, and confirm/dismiss/reopen

## Deployment

- **Frontend:** Vercel, at [outcoded.de](https://outcoded.de)
- **API:** Render, built from `backend/Dockerfile`, at `api.outcoded.de`
- **Database and sign-in:** Supabase, with separate dev and production projects
- **CI:** GitHub Actions runs ruff, pytest, eslint and the production build on every push

## Roadmap

1. ✅ Database, API, sign-in, event logging
2. ✅ Practice, Code-Off, matchmaking, Glicko-2 ratings, leaderboard
3. ✅ Question calibration, cheat flags, analytics dashboard
4. ✅ Rooms, team battles, guest play, themes, deployment on outcoded.de
5. ✅ AI question generator with sandbox verification; "why was I wrong?"
6. ⏳ Daily puzzle, sound, profile customisation, and an experiment comparing AI difficulty guesses with real results