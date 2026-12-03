import { useEffect, useState } from 'react'
import { canHover } from '../hooks/useHoverOpen'
import { api, type PlayerProfile, type TopicStat } from '../lib/api'
import { formatRating } from '../lib/rating'
import RatingChart from './RatingChart'
import TopicRadar from './TopicRadar'
import Loader from './Loader'

type Props = {
  username: string
  onOpenPlayer: (username: string) => void
}

function timeAgo(iso: string): string {
  const minutes = Math.round((Date.now() - new Date(iso).getTime()) / 60000)
  if (minutes < 1) return 'just now'
  if (minutes < 60) return `${minutes}m ago`
  const hours = Math.round(minutes / 60)
  if (hours < 24) return `${hours}h ago`
  return `${Math.round(hours / 24)}d ago`
}

export default function PlayerPage({ username, onOpenPlayer }: Props) {
  const [player, setPlayer] = useState<PlayerProfile | null>(null)
  const [error, setError] = useState('')

  useEffect(() => {
    let cancelled = false
    api
      .player(username)
      .then((p) => !cancelled && setPlayer(p))
      .catch((e) => !cancelled && setError(e instanceof Error ? e.message : String(e)))
    return () => {
      cancelled = true
    }
  }, [username])

  if (error) return <p className="auth-message">{error}</p>
  if (!player) return <Loader />

  const { record } = player
  const winRate = record.games ? Math.round((record.wins / record.games) * 100) : null
  
  // Topics that have questions (or that this player has answered before).
  const topics = player.topics.filter((t) => t.total > 0 || t.answered > 0)
  const rated = topics.filter((t): t is TopicStat & { skill: number } => t.skill !== null)
  const nameOf = (id: string | null) => player.topics.find((t) => t.id === id)?.name
  // Played, but not 5 answers yet: no skill rating, so not on the radar.
  const warming = topics.filter((t) => t.skill === null && t.answered > 0)

  return (
    <div className="player">
      <div className="player-head">
        <h2 className="player-name">
          {player.username}
          {player.guest && <span className="guest-tag">guest</span>}
        </h2>
        {!player.guest && (
          <p className="player-rating">{formatRating(player.rating, player.rating_deviation)}</p>
        )}
        <p className="picker-hint">
          {player.guest
            ? 'playing as a guest · no ranked yet'
            : player.rank !== null
              ? `#${player.rank} on the leaderboard`
              : `unranked · ${record.games}/${player.placement_matches} placement matches`}
        </p>
      </div>

      <div className="results-stats">
        <div>
          <span className="stat-value">{record.games}</span>
          <span className="stat-label">ranked games</span>
        </div>
        <div>
          <span className="stat-value">
            {record.wins}-{record.losses}-{record.draws}
          </span>
          <span className="stat-label">w-l-d</span>
        </div>
        <div>
          <span className="stat-value">{winRate === null ? '—' : `${winRate}%`}</span>
          <span className="stat-label">win rate</span>
        </div>
      </div>

      {player.history.length >= 2 ? (
        <section className="player-section">
          <h3 className="section-title">rating over time</h3>
          <RatingChart points={player.history} />
        </section>
      ) : (
        <p className="tagline">no ranked matches yet.</p>
      )}

      {topics.length > 0 && (
        <section className="player-section">
          <h3 className="section-title">skills by topic</h3>
          {rated.length >= 3 ? (
            <>
              <TopicRadar topics={rated} />
              <p className="chart-caption">
                {canHover() ? 'hover' : 'tap'} a point for details · skill is rated like the
                questions you beat
              </p>
            </>
          ) : (
            <p className="practice-note">
              5 answers in a topic gives it a skill rating. rate 3 topics to see your skill shape (
              {rated.length}/3 so far).
            </p>
          )}
          {player.strongest && (
            <p className="topic-summary">
              strongest: <strong>{nameOf(player.strongest)}</strong>
              {player.weakest && (
                <>
                  {' '}
                  · weakest: <strong>{nameOf(player.weakest)}</strong>
                </>
              )}
            </p>
          )}
          {warming.length > 0 && (
            <p className="warming">
              still warming up:{' '}
              {warming.map((t, i) => (
                <span key={t.id}>
                  {i > 0 && ' · '}
                  {t.name} <span className="warming-count">{Math.min(t.answered, 5)}/5</span>
                </span>
              ))}
            </p>
          )}
          {/* Before the radar exists (under 3 rated topics), the numbers go in a small table. */}
          {rated.length < 3 && rated.length > 0 && (
            <div className="topic-list">
              {rated.map((t) => (
                <div className="topic-row" key={t.id}>
                  <span className="topic-name">{t.name}</span>
                  <span className="topic-solved" title="different questions answered right">
                    <span className="topic-bar" aria-hidden="true">
                      <span style={{ width: `${t.total ? (t.solved / t.total) * 100 : 0}%` }} />
                    </span>
                    {t.solved}/{t.total}
                  </span>
                  <span className="topic-accuracy" title="answers right">
                    {Math.round((t.correct / t.answered) * 100)}%
                  </span>
                  <span className="topic-skill" title="skill">
                    {Math.round(t.skill)}
                  </span>
                </div>
              ))}
            </div>
          )}
        </section>
      )}

      {player.recent.length > 0 && (
        <section className="player-section">
          <h3 className="section-title">recent ranked matches</h3>
          <div className="recent-list">
            {player.recent.map((m, i) => (
              <div className="recent-row" key={i}>
                <span className={`result-badge ${m.result}`}>{m.result[0].toUpperCase()}</span>
                <span className="recent-vs">
                  vs{' '}
                  {m.opponent ? (
                    <button className="link" onClick={() => onOpenPlayer(m.opponent!)}>
                      {m.opponent}
                    </button>
                  ) : (
                    'deleted player'
                  )}
                  {m.forfeit && <span className="forfeit-tag">forfeit</span>}
                </span>
                <span className="recent-score">
                  {m.score_you}–{m.score_opponent}
                </span>
                <span className={m.change >= 0 ? 'rating-delta up' : 'rating-delta down'}>
                  {m.change >= 0 ? '+' : ''}
                  {m.change}
                </span>
                <span className="recent-when">{timeAgo(m.at)}</span>
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  )
}