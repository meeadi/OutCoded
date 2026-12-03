import { useEffect, useRef, useState, type FormEvent } from 'react'
import { api, ApiError } from '../lib/api'

type Props = {
  busy: boolean // creating a match or a room
  error: string | null
  onFriend: () => void
  onHost: () => void
  onJoinRoom: (code: string) => void
  onJoinMatch: (code: string) => void // a friend's code-off
  onBack: () => void
}

// A typed code, or a whole pasted invite link: "ABC 123", ".../?room=abc123", ".../?match=abc123".
function cleanCode(input: string): string {
  const fromLink = input.match(/[?&](?:room|match)=([a-z0-9]+)/i)
  return (fromLink ? fromLink[1] : input).toLowerCase().replace(/[^a-z0-9]/g, '')
}

const notFound = (e: unknown) => e instanceof ApiError && e.status === 404

// Code-off: one friend with a link, or a whole room (a club night, a class).
export default function CodeOffHub({
  busy,
  error,
  onFriend,
  onHost,
  onJoinRoom,
  onJoinMatch,
  onBack,
}: Props) {
  const [code, setCode] = useState('')
  const [message, setMessage] = useState<string | null>(null)
  const [checking, setChecking] = useState(false)
  const input = useRef<HTMLInputElement>(null)

  // Keyboard: 1 friend, 2 host, 3 jump to the code box, Esc back.
  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if (event.target instanceof HTMLInputElement) {
        if (event.key === 'Escape') input.current?.blur()
        return
      }
      if (busy) return
      if (['1', '2', '3'].includes(event.key)) event.preventDefault()
      if (event.key === '1') onFriend()
      else if (event.key === '2') onHost()
      else if (event.key === '3') input.current?.focus()
      else if (event.key === 'Escape') onBack()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [busy, onFriend, onHost, onBack])

  // Rooms and code-offs use the same kind of code: try a room first, then a friend's code-off.
  async function join(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const clean = cleanCode(code)
    if (!clean) return
    setChecking(true)
    setMessage(null)
    try {
      const room = await api.roomInfo(clean).catch((e) => {
        if (notFound(e)) return null
        throw e
      })
      if (room) {
        if (room.status === 'finished' || room.status === 'abandoned') {
          setMessage('that room has already finished.')
        } else {
          onJoinRoom(room.code)
        }
        return
      }
      const match = await api.matchInfo(clean)
      if (match.status === 'waiting') onJoinMatch(match.code)
      else setMessage('that code-off has already started or finished.')
    } catch (e) {
      setMessage(
        notFound(e)
          ? 'nothing with that code. check it with your friend or the host?'
          : e instanceof Error
            ? e.message
            : String(e),
      )
    } finally {
      setChecking(false)
    }
  }

  return (
    <div className="menu">
      <button className="mode" onClick={onFriend} disabled={busy}>
        <span className="option-key">1</span>
        <span className="mode-name">vs a friend</span>
        <span className="mode-desc">a link or a QR code. 5 rounds, head to head, no rating.</span>
      </button>
      <button className="mode" onClick={onHost} disabled={busy}>
        <span className="option-key">2</span>
        <span className="mode-name">host a room</span>
        <span className="mode-desc">
          up to 50 players on one screen. great for a club night or a class.
        </span>
      </button>
      <form className="mode join-room" onSubmit={join}>
        <span className="option-key">3</span>
        <span className="mode-name">join with a code</span>
        <div className="name-row">
          <input
            ref={input}
            value={code}
            onChange={(e) => setCode(e.target.value)}
            placeholder="a room or a code-off"
            aria-label="room or code-off code"
            autoComplete="off"
            autoCapitalize="characters"
            spellCheck={false}
          />
          <button className="btn-primary" type="submit" disabled={checking || !cleanCode(code)}>
            {checking ? '...' : 'join'}
          </button>
        </div>
      </form>
      {(message || error) && <p className="auth-message">{message ?? error}</p>}
      <button className="link" onClick={onBack}>
        ← menu
      </button>
    </div>
  )
}