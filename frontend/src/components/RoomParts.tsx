import type { Standing, TeamScore } from '../lib/room'

// Pieces shared by the host's and the players' room screens.

type StandingsProps = {
  standings: Standing[]
  you?: string // highlighted
  limit?: number // show the top N (plus you, if you're further down)
  onKick?: (username: string) => void // host only
}

export function Standings({ standings, you, limit, onKick }: StandingsProps) {
  let rows = limit ? standings.slice(0, limit) : standings
  const mine = standings.find((s) => s.username === you)
  if (limit && mine && !rows.includes(mine)) rows = [...rows, mine]

  return (
    <ol className="standings">
      {rows.map((s) => (
        <li
          key={s.username}
          className={`standing ${s.username === you ? 'me' : ''} ${s.connected ? '' : 'away'}`}
        >
          <span className="standing-place">{s.place}</span>
          <span className="standing-name">
            {s.team !== null && <span className={`team-dot team-${s.team}`} aria-hidden="true" />}
            {s.username}
            {!s.connected && <span className="standing-away"> away</span>}
          </span>
          {s.last_points !== null && s.last_points > 0 && (
            <span className="standing-gain">+{s.last_points}</span>
          )}
          <span className="standing-score">{s.score}</span>
          {onKick && (
            <button
              className="kick"
              onClick={() => onKick(s.username)}
              title={`remove ${s.username}`}
              aria-label={`remove ${s.username}`}
            >
              ×
            </button>
          )}
        </li>
      ))}
    </ol>
  )
}

// Team battle: tabs on the left, spaces on the right. Each side's width is its share
// of the two averages, so the bar leans towards whoever's ahead.
export function TeamBar({ teams, mine }: { teams: TeamScore[]; mine?: 0 | 1 | null }) {
  const [tabs, spaces] = teams
  const sum = tabs.score + spaces.score
  const share = sum ? (tabs.score / sum) * 100 : 50
  return (
    <div
      className="team-bar"
      aria-label={`${tabs.name} ${tabs.score}, ${spaces.name} ${spaces.score}`}
    >
      <div className="team-bar-labels">
        {teams.map((t) => (
          <span
            key={t.team}
            className={`team-label team-${t.team} ${mine === t.team ? 'mine' : ''}`}
          >
            <strong>{t.name}</strong> {t.score}
            <span className="team-members">
              {t.members} {t.members === 1 ? 'player' : 'players'}
              {mine === t.team && ' · you'}
            </span>
          </span>
        ))}
      </div>
      <div className="team-bar-track">
        <div className="team-bar-fill team-0" style={{ width: `${share}%` }} />
        <div className="team-bar-fill team-1" style={{ width: `${100 - share}%` }} />
      </div>
    </div>
  )
}

// Second, first, third: the classic podium. Ties share a step.
export function Podium({ standings }: { standings: Standing[] }) {
  const top = standings.slice(0, 3)
  const order = [top[1], top[0], top[2]].filter(Boolean)
  return (
    <div className="podium" aria-label="podium">
      {order.map((s) => (
        <div key={s.username} className={`podium-step p${Math.min(s.place, 3)}`}>
          <span className="podium-name">{s.username}</span>
          <span className="podium-score">{s.score}</span>
          <div className="podium-block">{s.place}</div>
        </div>
      ))}
    </div>
  )
}

// A big number that pops each second: 3, 2, 1.
export function Countdown({ seconds, done = 'go!' }: { seconds: number; done?: string }) {
  return (
    <p key={seconds} className="countdown">
      {seconds > 0 ? seconds : done}
    </p>
  )
}