import { useEffect } from 'react'
import { formatRating } from '../lib/rating'

type Props = {
  rating: number
  rd: number
  guest: boolean // guests see ranked, but it asks them to sign up
  onPractice: () => void
  onRanked: () => void
  onFriend: () => void
  onLeaderboard: () => void
  busy: boolean
}

export default function Menu({
  rating,
  rd,
  guest,
  onPractice,
  onRanked,
  onFriend,
  onLeaderboard,
  busy,
}: Props) {
  // Keyboard: 1 practice, 2 ranked, 3 friend, 4 leaderboard.
  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if (busy) return
      // Use the key up, so it isn't also typed into the next screen (the sign-up email box).
      if (['1', '2', '3', '4'].includes(event.key)) event.preventDefault()
      if (event.key === '1') onPractice()
      if (event.key === '2') onRanked()
      if (event.key === '3') onFriend()
      if (event.key === '4') onLeaderboard()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onPractice, onRanked, onFriend, onLeaderboard, busy])

  return (
    <div className="menu">
      <button className="mode" onClick={onPractice} disabled={busy}>
        <span className="option-key">1</span>
        <span className="mode-name">practice</span>
        <span className="mode-desc">pick topics and a mode. rush, blitz, survival, zen, review.</span>
      </button>
      <button className="mode" onClick={onRanked} disabled={busy}>
        <span className="option-key">2</span>
        <span className="mode-name">
          ranked code-off{' '}
          {guest ? (
            <span className="mode-rating">🔒</span>
          ) : (
            <span className="mode-rating">{formatRating(rating, rd)}</span>
          )}
        </span>
        <span className="mode-desc">
          {guest
            ? 'sign up to get a rating. your guest progress comes with you.'
            : 'get matched with someone your level. rating on the line.'}
        </span>
      </button>
      <button className="mode" onClick={onFriend} disabled={busy}>
        <span className="option-key">3</span>
        <span className="mode-name">code-off a friend</span>
        <span className="mode-desc">send a link. 5 rounds. no rating, just bragging rights.</span>
      </button>
      <button className="mode small" onClick={onLeaderboard} disabled={busy}>
        <span className="option-key">4</span>
        <span className="mode-name">leaderboard</span>
        <span className="mode-desc">who's actually cracked.</span>
      </button>
    </div>
  )
}