import { useEffect, useRef } from 'react'
import { useAwayTimer } from '../hooks/useAwayTimer'
import { useNow } from '../hooks/useNow'
import { celebrate, punish, sparkle, victory } from '../lib/effects'
import { ordinal, secondsUntil, teamResult, type RoomState } from '../lib/room'
import QuestionCard from './QuestionCard'
import { Countdown, Podium, Standings, TeamBar } from './RoomParts'

type Props = {
  code: string
  state: RoomState
  effects: boolean
  answer: (choice: number | null, awayMs: number) => void
  onTeam: (team: 0 | 1) => void // team battle: pick a side in the lobby
  onLeave: () => void
  onExit: () => void
}

// What a player sees, on their phone: the question, then how they did and where they stand.
export default function RoomPlayer({
  code,
  state,
  effects,
  answer,
  onTeam,
  onLeave,
  onExit,
}: Props) {
  const now = useNow(state.phase === 'starting' || state.phase === 'reveal')
  const away = useAwayTimer()
  const streak = useRef(0)
  const playing = state.players.filter((p) => p.connected).length
  const me = state.players.find((p) => p.username === state.you)
  const myTeam = me?.team ?? null
  const teamName = (t: 0 | 1) => state.teams?.[t].name ?? (t === 0 ? 'tabs' : 'spaces')

  // A new question: start counting time spent in another tab from zero.
  const roundNumber = state.round?.round
  useEffect(() => {
    if (roundNumber) away.reset()
  }, [roundNumber, away])

  // Sparkles for a right answer, a shake for a wrong one, confetti for the podium.
  const effectsRef = useRef(effects)
  useEffect(() => {
    effectsRef.current = effects
  }, [effects])
  const celebrated = useRef(0) // the last round we reacted to
  useEffect(() => {
    const reveal = state.reveal
    if (!reveal?.you || reveal.round === celebrated.current) return
    celebrated.current = reveal.round
    streak.current = reveal.you.correct ? streak.current + 1 : 0
    if (!effectsRef.current) return
    if (!reveal.you.correct) punish()
    else if (streak.current >= 3) celebrate(streak.current)
    else sparkle()
  }, [state.reveal])
  // Confetti for the podium, or (team battle) only for the winning team.
  const ended = state.phase === 'over' ? state.over : null
  const won = ended?.teams
    ? myTeam !== null && ended.teams[myTeam].place === 1
    : !!me && me.place <= 3
  useEffect(() => {
    if (won && effectsRef.current) victory()
  }, [won])

  // Keyboard: 1-4 to answer.
  const canAnswer = state.phase === 'question' && !state.locked && state.round !== null
  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if (!canAnswer || !state.round) return
      const n = Number(event.key)
      if (n >= 1 && n <= state.round.question.options.length) answer(n - 1, away.read())
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [canAnswer, state.round, answer, away])

  const leaveButton = (
    <button className="link" onClick={onLeave}>
      leave room
    </button>
  )

  if (state.phase === 'lobby') {
    return (
      <div className="codeoff-center room-wait">
        <p className="picker-hint">you're in as</p>
        <h2 className="room-you">{state.you}</h2>
        <p className="waiting-dots">
          waiting for {state.host} to start<span>.</span>
          <span>.</span>
          <span>.</span>
        </p>
        <p className="picker-hint">
          {playing} {playing === 1 ? 'player' : 'players'} here · room {code.toUpperCase()}
        </p>
        {state.settings?.mode === 'teams' ? (
          // Team battle: tap a side to join it.
          <div className="team-pick">
            {([0, 1] as const).map((t) => {
              const members = state.players.filter((p) => p.team === t)
              return (
                <button
                  key={t}
                  className={`team-card team-${t} ${myTeam === t ? 'on' : ''}`}
                  onClick={() => onTeam(t)}
                  aria-pressed={myTeam === t}
                >
                  <span className="team-card-name">{teamName(t)}</span>
                  <span className="team-card-count">
                    {members.length} {members.length === 1 ? 'player' : 'players'}
                  </span>
                  <span className="team-card-hint">
                    {myTeam === t ? "you're here" : 'tap to join'}
                  </span>
                  <span className="team-card-names">
                    {members.map((p) => p.username).join(', ')}
                  </span>
                </button>
              )
            })}
          </div>
        ) : (
          <div className="chips room-players">
            {state.players.map((p) => (
              <span key={p.username} className={`chip ${p.username === state.you ? 'on' : ''}`}>
                {p.username}
              </span>
            ))}
          </div>
        )}
        {leaveButton}
      </div>
    )
  }

  if (state.phase === 'starting') {
    return (
      <div className="codeoff-center">
        <p className="picker-hint">{playing} players · good luck</p>
        <Countdown seconds={secondsUntil(state.startsAt, now)} />
      </div>
    )
  }

  if (state.phase === 'over' && state.over && me) {
    const { over } = state
    return (
      <div className="room-over">
        <h2 className="over-title">
          {over.teams
            ? teamResult(over.teams)
            : me.place === 1
              ? 'you outcoded everyone'
              : `you finished ${ordinal(me.place)}`}
        </h2>
        <p className="over-subtitle">
          {over.teams && myTeam !== null && `you were on ${teamName(myTeam)} · `}
          {over.teams && `you finished ${ordinal(me.place)} · `}
          {me.score} points · {over.standings.length} players
          {over.ended_early && ' · the host ended it early'}
        </p>
        {over.teams && <TeamBar teams={over.teams} mine={myTeam} />}
        <Podium standings={over.standings} />
        <Standings standings={over.standings} you={state.you} limit={10} />
        <button className="btn-primary" onClick={onExit}>
          ← menu
        </button>
      </div>
    )
  }

  if (state.phase === 'between' || !state.round) {
    return (
      <div className="codeoff-center room-wait">
        <h2 className="room-you">{state.you}</h2>
        <p className="waiting-dots">
          next question coming up<span>.</span>
          <span>.</span>
          <span>.</span>
        </p>
        {me && (
          <p className="picker-hint">
            {ordinal(me.place)} · {me.score} points
          </p>
        )}
        {leaveButton}
      </div>
    )
  }

  const { round, reveal, progress } = state
  const revealed = state.phase === 'reveal' && reveal
  const you = revealed ? reveal.you : null

  return (
    <div className="rush room-play">
      <div className="room-bar">
        <span>
          question {round.round}/{round.of}
        </span>
        {myTeam !== null && (
          <span className={`team-chip team-${myTeam}`}>
            <span className={`team-dot team-${myTeam}`} aria-hidden="true" />
            {teamName(myTeam)}
          </span>
        )}
        {me && (
          <span>
            {ordinal(me.place)} · {me.score}
          </span>
        )}
      </div>

      <QuestionCard
        question={round.question}
        roundKey={`${code}-${round.round}`}
        running={state.phase === 'question' && !state.locked}
        elapsedMs={state.elapsedMs}
        picked={state.picked}
        correctChoice={revealed ? reveal.correct_choice : null}
        disabled={!canAnswer}
        onAnswer={(choice) => answer(choice, away.read())}
      />

      {state.phase === 'question' && state.locked && (
        <p className="waiting-note">
          locked in · {progress.answered}/{progress.total} answered
        </p>
      )}

      {revealed && (
        <div className="result">
          {you ? (
            <p className={you.correct ? 'verdict good' : 'verdict bad'}>
              {you.correct ? 'correct!' : you.timed_out ? "time's up" : 'nope'}
              <span className="points"> +{you.points}</span>
            </p>
          ) : (
            <p className="verdict">you joined after this one started</p>
          )}
          <p className="room-place">
            {ordinal(reveal.place ?? me?.place ?? 0)} of {reveal.standings.length} ·{' '}
            {reveal.score ?? me?.score ?? 0} points
          </p>
          {reveal.teams && <TeamBar teams={reveal.teams} mine={myTeam} />}
          <Standings standings={reveal.standings} you={state.you} limit={5} />
          <p className="explanation">{reveal.explanation}</p>
          <p className="next-note">
            {reveal.round < reveal.of ? 'next question in ' : 'final results in '}
            {secondsUntil(state.revealedAt + reveal.next_in * 1000, now)}...
          </p>
        </div>
      )}
    </div>
  )
}