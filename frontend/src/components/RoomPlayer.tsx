import { useEffect, useRef } from 'react'
import { useAwayTimer } from '../hooks/useAwayTimer'
import { useNow } from '../hooks/useNow'
import { celebrate, punish, sparkle, victory } from '../lib/effects'
import { ordinal, secondsUntil, type RoomState } from '../lib/room'
import QuestionCard from './QuestionCard'
import { Countdown, Podium, Standings } from './RoomParts'

type Props = {
  code: string
  state: RoomState
  effects: boolean
  answer: (choice: number | null, awayMs: number) => void
  onLeave: () => void
  onExit: () => void
}

// What a player sees, on their phone: the question, then how they did and where they stand.
export default function RoomPlayer({ code, state, effects, answer, onLeave, onExit }: Props) {
  const now = useNow(state.phase === 'starting' || state.phase === 'reveal')
  const away = useAwayTimer()
  const streak = useRef(0)
  const playing = state.players.filter((p) => p.connected).length
  const me = state.players.find((p) => p.username === state.you)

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
  const finalPlace = state.phase === 'over' ? me?.place : undefined
  useEffect(() => {
    if (finalPlace && finalPlace <= 3 && effectsRef.current) victory()
  }, [finalPlace])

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
        <div className="chips room-players">
          {state.players.map((p) => (
            <span key={p.username} className={`chip ${p.username === state.you ? 'on' : ''}`}>
              {p.username}
            </span>
          ))}
        </div>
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
          {me.place === 1 ? 'you outcoded everyone' : `you finished ${ordinal(me.place)}`}
        </h2>
        <p className="over-subtitle">
          {me.score} points · {over.standings.length} players
          {over.ended_early && ' · the host ended it early'}
        </p>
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