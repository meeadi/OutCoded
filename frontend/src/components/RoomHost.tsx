import { useEffect, useState } from 'react'
import { useNow } from '../hooks/useNow'
import { api, type PracticeTopic } from '../lib/api'
import { roomLink, secondsUntil, type Difficulty, type RoomState } from '../lib/room'
import QrCode from './QrCode'
import QuestionCard from './QuestionCard'
import { Countdown, Podium, Standings } from './RoomParts'

type Props = {
  code: string
  state: RoomState
  send: (message: object) => void
  onExit: () => void
  onHostAnother: () => void
}

const DIFFICULTIES: { id: Difficulty; name: string }[] = [
  { id: 'any', name: 'any' },
  { id: 'easy', name: 'easy' },
  { id: 'medium', name: 'medium' },
  { id: 'hard', name: 'hard' },
]

// The host runs the room from a big screen. They never see an answer before the
// players do: questions arrive without one, and the reveal comes for everyone at once.
export default function RoomHost({ code, state, send, onExit, onHostAnother }: Props) {
  const now = useNow(state.phase === 'starting' || state.phase === 'reveal')
  const [confirmEnd, setConfirmEnd] = useState(false)
  const connected = state.players.filter((p) => p.connected).length

  // Keyboard: Enter starts the game (lobby) or skips to the next question (results).
  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if (event.key !== 'Enter') return
      if (event.target instanceof HTMLInputElement) return
      if (state.phase === 'lobby' && connected > 0) send({ type: 'start' })
      else if (state.phase === 'reveal') send({ type: 'next' })
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [state.phase, connected, send])

  const kick = (username: string) => send({ type: 'kick', username })

  if (state.phase === 'lobby') {
    return <HostLobby code={code} state={state} send={send} onKick={kick} onExit={onExit} />
  }

  if (state.phase === 'starting') {
    return (
      <div className="codeoff-center">
        <p className="picker-hint">{connected} players · get ready</p>
        <Countdown seconds={secondsUntil(state.startsAt, now)} />
      </div>
    )
  }

  if (state.phase === 'over' && state.over) {
    const { over } = state
    return (
      <div className="room-over">
        <h2 className="over-title">that's a wrap</h2>
        <p className="over-subtitle">
          {over.rounds_played} of {over.of} questions
          {over.ended_early && ' · ended early'}
          {over.note && ` · ${over.note}`}
        </p>
        <Podium standings={over.standings} />
        <Standings standings={over.standings} />
        <button className="btn-primary" onClick={onHostAnother}>
          host another room
        </button>
        <button className="link" onClick={onExit}>
          ← menu
        </button>
      </div>
    )
  }

  const endControls = (
    <p className="room-controls">
      {confirmEnd ? (
        <>
          end the game for everyone?{' '}
          <button className="link danger" onClick={() => send({ type: 'end' })}>
            end it
          </button>{' '}
          ·{' '}
          <button className="link" onClick={() => setConfirmEnd(false)}>
            keep playing
          </button>
        </>
      ) : (
        <button className="link" onClick={() => setConfirmEnd(true)}>
          end game
        </button>
      )}
    </p>
  )

  if (state.phase === 'between' || !state.round) {
    return (
      <div className="codeoff-center">
        <p className="picker-hint">next question coming up...</p>
        {endControls}
      </div>
    )
  }

  const { round, reveal, progress } = state
  const revealed = state.phase === 'reveal' && reveal
  const picks = revealed ? (reveal.picks ?? []) : []
  const most = Math.max(1, ...picks)

  return (
    <div className="room-host-play">
      <div className="room-bar">
        <span>
          question {round.round}/{round.of}
        </span>
        <span className="room-bar-code">join: {code.toUpperCase()}</span>
        <span>
          {revealed
            ? `${reveal.answered}/${reveal.total} answered`
            : `${progress.answered}/${progress.total} answered`}
        </span>
      </div>
      {!revealed && (
        <div className="answered-bar" aria-hidden="true">
          <div style={{ width: `${(progress.answered / Math.max(1, progress.total)) * 100}%` }} />
        </div>
      )}

      <div className="room-host-question">
        <QuestionCard
          question={round.question}
          roundKey={`${code}-${round.round}`}
          running={state.phase === 'question'}
          elapsedMs={state.elapsedMs}
          picked={null}
          correctChoice={revealed ? reveal.correct_choice : null}
          disabled
          onAnswer={() => {}}
        />
      </div>

      {revealed && (
        <div className="room-reveal">
          {/* How the room voted: one bar per option, the right one in green. */}
          <div className="picks" aria-label="answers per option">
            {picks.map((count, i) => (
              <div key={i} className={`pick ${i === reveal.correct_choice ? 'right' : ''}`}>
                <span className="option-key">{i + 1}</span>
                <div className="pick-bar">
                  <div style={{ width: `${(count / most) * 100}%` }} />
                </div>
                <span className="pick-count">{count}</span>
              </div>
            ))}
          </div>
          <p className="explanation">{reveal.explanation}</p>
          <Standings standings={reveal.standings} limit={10} onKick={kick} />
          <p className="next-note">
            {reveal.round < reveal.of
              ? `next question in ${secondsUntil(state.revealedAt + reveal.next_in * 1000, now)}...`
              : `final results in ${secondsUntil(state.revealedAt + reveal.next_in * 1000, now)}...`}{' '}
            <button className="link" onClick={() => send({ type: 'next' })}>
              skip (enter)
            </button>
          </p>
        </div>
      )}
      {endControls}
    </div>
  )
}

function HostLobby({
  code,
  state,
  send,
  onKick,
  onExit,
}: {
  code: string
  state: RoomState
  send: (message: object) => void
  onKick: (username: string) => void
  onExit: () => void
}) {
  const [topics, setTopics] = useState<PracticeTopic[]>([])
  const [copied, setCopied] = useState(false)
  const link = roomLink(code)
  const settings = state.settings
  const connected = state.players.filter((p) => p.connected).length

  useEffect(() => {
    let cancelled = false
    api
      .practiceTopics()
      .then((d) => !cancelled && setTopics(d.topics))
      .catch(() => {}) // no topic list: the room plays every topic
    return () => {
      cancelled = true
    }
  }, [])

  function change(next: Partial<{ topics: string[]; difficulty: Difficulty; rounds: number }>) {
    if (!settings) return
    send({
      type: 'settings',
      topics: settings.topics,
      difficulty: settings.difficulty,
      rounds: settings.rounds,
      ...next,
    })
  }

  function toggleTopic(id: string) {
    if (!settings) return
    const on = settings.topics.includes(id)
    change({ topics: on ? settings.topics.filter((t) => t !== id) : [...settings.topics, id] })
  }

  async function copy() {
    try {
      await navigator.clipboard.writeText(link)
      setCopied(true)
      setTimeout(() => setCopied(false), 1500)
    } catch {
      // clipboard blocked: the link is on screen anyway
    }
  }

  const short = link.replace(/^https?:\/\//, '')

  return (
    <div className="room-lobby">
      <section className="room-join">
        <p className="practice-label">scan to join</p>
        <QrCode text={link} size={220} />
        <p className="room-code" aria-label="room code">
          {code.toUpperCase()}
        </p>
        <p className="room-url">{short}</p>
        <button className="link" onClick={copy}>
          {copied ? 'copied!' : 'copy link'}
        </button>
      </section>

      <section className="room-side">
        <h2 className="auth-title">
          {connected} {connected === 1 ? 'player' : 'players'}{' '}
          <span className="room-max">/ {state.maxPlayers}</span>
        </h2>
        {state.players.length === 0 ? (
          <p className="waiting-dots">
            waiting for players<span>.</span>
            <span>.</span>
            <span>.</span>
          </p>
        ) : (
          <div className="chips room-players">
            {state.players.map((p) => (
              <span key={p.username} className={`chip ${p.connected ? '' : 'away'}`}>
                {p.username}
                <button
                  className="kick"
                  onClick={() => onKick(p.username)}
                  title={`remove ${p.username}`}
                  aria-label={`remove ${p.username}`}
                >
                  ×
                </button>
              </span>
            ))}
          </div>
        )}

        {settings && (
          <>
            <div className="practice-section">
              <p className="practice-label">topics</p>
              <div className="chips">
                <button
                  className={`chip ${settings.topics.length === 0 ? 'on' : ''}`}
                  onClick={() => change({ topics: [] })}
                >
                  all
                </button>
                {topics.map((t) => (
                  <button
                    key={t.id}
                    className={`chip ${settings.topics.includes(t.id) ? 'on' : ''}`}
                    onClick={() => toggleTopic(t.id)}
                  >
                    {t.name}
                  </button>
                ))}
              </div>
            </div>

            <div className="practice-section">
              <p className="practice-label">difficulty</p>
              <div className="segmented four">
                {DIFFICULTIES.map((d) => (
                  <button
                    key={d.id}
                    className={settings.difficulty === d.id ? 'on' : ''}
                    onClick={() => change({ difficulty: d.id })}
                  >
                    <span className="segment-name">{d.name}</span>
                  </button>
                ))}
              </div>
            </div>

            <div className="practice-section">
              <p className="practice-label">questions</p>
              <div className="stepper">
                <button
                  onClick={() => change({ rounds: settings.rounds - 1 })}
                  disabled={settings.rounds <= 3}
                  aria-label="fewer questions"
                >
                  −
                </button>
                <span className="stepper-value">{settings.rounds}</span>
                <button
                  onClick={() => change({ rounds: settings.rounds + 1 })}
                  disabled={settings.rounds >= 30}
                  aria-label="more questions"
                >
                  +
                </button>
              </div>
            </div>

            <p className="practice-note">
              {settings.available === 0
                ? 'no questions match these settings yet.'
                : settings.available < settings.rounds
                  ? `only ${settings.available} questions match, so the game will be ${settings.available} long.`
                  : `${settings.available} questions match · unrated · you watch, they play`}
            </p>
          </>
        )}

        <button
          className="btn-primary practice-start"
          onClick={() => send({ type: 'start' })}
          disabled={connected === 0 || settings?.available === 0}
        >
          {connected === 0 ? 'waiting for players' : 'start (enter)'}
        </button>
        {state.notice && <p className="auth-message">{state.notice}</p>}
        <button className="link" onClick={onExit}>
          ← back to menu
        </button>
      </section>
    </div>
  )
}