import { useCallback, useEffect, useState, type RefObject } from 'react'
import { api, type Profile } from '../lib/api'
import { finishingSignup } from '../lib/guest'
import { savedSession, type PracticeSettings } from '../lib/practice'
import { supabase } from '../lib/supabase'
import CodeOff from './CodeOff'
import CodeOffHub from './CodeOffHub'
import Leaderboard from './Leaderboard'
import LoadingScreen from './LoadingScreen'
import Menu from './Menu'
import PlayerPage from './PlayerPage'
import Practice from './Practice'
import PracticeHub from './PracticeHub'
import Queue from './Queue'
import Room from './Room'
import SaveProgress from './SaveProgress'
import type { NavState, NavTarget } from './SideMenu'
import UsernamePicker from './UsernamePicker'

type Props = {
  effects: boolean
  navigateRef: RefObject<((target: NavTarget) => void) | null> // filled in here, used by the side menu
  onNavState: (state: NavState | null) => void
}

type Mode =
  | { kind: 'menu' }
  | { kind: 'hub' } // practice: pick topics, difficulty and mode
  | { kind: 'practice'; settings: PracticeSettings }
  | { kind: 'queue' }
  | { kind: 'codeoff'; code: string } // a 1v1 match
  | { kind: 'codeoffs' } // choose: vs a friend, host a room, join a room
  | { kind: 'room'; code: string }
  | { kind: 'leaderboard' }
  | { kind: 'player'; username: string }
  | { kind: 'save'; reason: 'ranked' | null; step: 'email' | 'password' } // guest -> full account

// Invite links look like ...?match=abc123 or ...?room=abc123. A refresh mid-practice goes back to it.
function initialMode(): Mode {
  const params = new URLSearchParams(window.location.search)
  const match = params.get('match')
  if (match) return { kind: 'codeoff', code: match }
  const room = params.get('room')
  if (room) return { kind: 'room', code: room.toLowerCase() }
  const saved = savedSession()
  return saved ? { kind: 'practice', settings: saved.settings } : { kind: 'menu' }
}

// Keep the address bar on the current match or room, so a refresh (or sharing it) gets back in.
function setInviteInUrl(kind: 'match' | 'room' | null, code?: string) {
  const url = new URL(window.location.href)
  url.searchParams.delete('match')
  url.searchParams.delete('room')
  if (kind && code) url.searchParams.set(kind, code)
  window.history.replaceState(null, '', url)
}

const setMatchInUrl = (code: string | null) => setInviteInUrl(code ? 'match' : null, code ?? '')

// Loads the player's profile. New players pick a name first, then they can play.
export default function Home({ effects, navigateRef, onNavState }: Props) {
  const [profile, setProfile] = useState<Profile | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [mode, setMode] = useState<Mode>(initialMode)
  const [creating, setCreating] = useState(false)
  const [attempt, setAttempt] = useState(0) // bump to retry loading the profile
  const [matchLive, setMatchLive] = useState(false)
  const [confirmLeave, setConfirmLeave] = useState(false) // guests: "sure? this loses everything"

  useEffect(() => {
    let cancelled = false
    api
      .me()
      .then((p) => {
        if (cancelled) return
        setProfile(p)
        // Back from the confirmation email: the email counts now, so on to the password.
        if (finishingSignup() && !p.guest) setMode({ kind: 'save', reason: null, step: 'password' })
      })
      .catch((e) => !cancelled && setError(e instanceof Error ? e.message : String(e)))
    return () => {
      cancelled = true
    }
  }, [attempt])

  const goToMenu = useCallback(() => {
    setMatchInUrl(null)
    setMode({ kind: 'menu' })
    api
      .me()
      .then(setProfile)
      .catch(() => {}) // pick up a new rating after a ranked match
  }, [])

  // Stable on purpose: the queue reconnects if this function changes.
  const joinMatch = useCallback((code: string) => {
    setMatchInUrl(code)
    setMode({ kind: 'codeoff', code })
  }, [])

  // Guests can't play ranked: show them how to sign up instead.
  const guest = Boolean(profile?.guest)
  const findRanked = useCallback(() => {
    setMatchInUrl(null)
    setMode(guest ? { kind: 'save', reason: 'ranked', step: 'email' } : { kind: 'queue' })
  }, [guest])

  const openPlayer = useCallback((username: string) => {
    setMatchInUrl(null)
    setMode({ kind: 'player', username })
  }, [])

  const joinRoom = useCallback((code: string) => {
    setInviteInUrl('room', code)
    setMode({ kind: 'room', code })
  }, [])

  // Hosting: the room opens straight away; settings can be changed in its lobby.
  async function hostRoom() {
    setCreating(true)
    setError(null)
    try {
      const { code } = await api.createRoom()
      joinRoom(code)
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setCreating(false)
    }
  }

  async function startFriendMatch() {
    setCreating(true)
    setError(null)
    try {
      const { code } = await api.createMatch()
      joinMatch(code)
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setCreating(false)
    }
  }

  // Let the side menu drive the screens.
  useEffect(() => {
    navigateRef.current = (target: NavTarget) => {
      if (target === 'menu') goToMenu()
      else if (target === 'practice') {
        setMatchInUrl(null)
        setMode({ kind: 'hub' })
      } else if (target === 'ranked') findRanked()
      else if (target === 'codeoff') {
        setMatchInUrl(null)
        setMode({ kind: 'codeoffs' })
      }
      else if (target === 'leaderboard') {
        setMatchInUrl(null)
        setMode({ kind: 'leaderboard' })
      } else if (profile?.username) openPlayer(profile.username)
    }
  })

  // Tell the side menu where we are (or that there's no menu yet: no username).
  const current: NavTarget | null =
    mode.kind === 'queue'
      ? 'ranked'
      : mode.kind === 'player'
        ? mode.username === profile?.username
          ? 'profile'
          : null
        : mode.kind === 'codeoff' || mode.kind === 'save'
          ? null
            : mode.kind === 'codeoffs' || mode.kind === 'room'
            ? 'codeoff'
          : mode.kind === 'hub' || mode.kind === 'practice'
            ? 'practice'
            : mode.kind
  const ready = Boolean(profile?.username)
  useEffect(() => {
    onNavState(ready ? { current, inMatch: matchLive } : null)
  }, [ready, current, matchLive, onNavState])
  useEffect(() => () => onNavState(null), [onNavState])

  if (!profile && error) {
    return (
      <div className="load-failed">
        <p className="auth-message">couldn't reach the server: {error}</p>
        <button
          className="btn-primary"
          onClick={() => {
            setError(null)
            setAttempt((a) => a + 1)
          }}
        >
          try again
        </button>
      </div>
    )
  }
  if (!profile) return <LoadingScreen animate={effects} />
  if (!profile.username) return <UsernamePicker onDone={setProfile} />

  return (
    <div className="home">
      {/* Keyed by screen, so switching screens replays the fade-in. */}
      <div className="page" key={mode.kind}>
        {mode.kind === 'menu' && (
          <>
            <Menu
              rating={profile.rating}
              rd={profile.rating_deviation}
              guest={guest}
              onPractice={() => setMode({ kind: 'hub' })}
              onRanked={findRanked}
              onCodeOff={() => {
                setError(null)
                setMode({ kind: 'codeoffs' })
              }}
              onLeaderboard={() => setMode({ kind: 'leaderboard' })}
              busy={creating}
            />
            {error && <p className="auth-message">{error}</p>}
          </>
        )}
        {mode.kind === 'hub' && (
          <PracticeHub
            onStart={(settings) => setMode({ kind: 'practice', settings })}
            onBack={goToMenu}
          />
        )}
        {mode.kind === 'practice' && (
          <Practice
            settings={mode.settings}
            effects={effects}
            onChangeSettings={() => setMode({ kind: 'hub' })}
          />
        )}
        {mode.kind === 'queue' && <Queue onMatched={joinMatch} onCancel={goToMenu} />}
        {mode.kind === 'leaderboard' && (
          <Leaderboard me={profile.username} guest={guest} onOpenPlayer={openPlayer} />
        )}
        {mode.kind === 'player' && (
          // The key reloads the page when you jump from one player to another.
          <PlayerPage key={mode.username} username={mode.username} onOpenPlayer={openPlayer} />
        )}
        {mode.kind === 'save' && (
          <SaveProgress reason={mode.reason} step={mode.step} onDone={goToMenu} onBack={goToMenu} />
        )}
        {mode.kind === 'codeoffs' && (
          <CodeOffHub
            busy={creating}
            error={error}
            onFriend={startFriendMatch}
            onHost={hostRoom}
            onJoin={joinRoom}
            onBack={goToMenu}
          />
        )}
        {mode.kind === 'room' && (
          <Room
            // A new room means a fresh connection and fresh state.
            key={mode.code}
            code={mode.code}
            effects={effects}
            onExit={goToMenu}
            onHostAnother={hostRoom}
          />
        )}
        {mode.kind === 'codeoff' && (
          <CodeOff
            // A new key for every match means a fresh connection and fresh state.
            key={mode.code}
            code={mode.code}
            effects={effects}
            onExit={goToMenu}
            onNewMatch={(rated) => (rated ? findRanked() : startFriendMatch())}
            onLiveChange={setMatchLive}
          />
        )}
      </div>

      <p className="signed-in">
        {mode.kind !== 'menu' && !matchLive && (
          <>
            <button className="link" onClick={goToMenu}>
              menu
            </button>{' '}
            ·{' '}
          </>
        )}
        playing as{' '}
        <button className="link you" onClick={() => openPlayer(profile.username!)}>
          {profile.username}
        </button>
        {guest && (
          <>
            {' '}
            <span className="guest-tag">guest</span> ·{' '}
            <button
              className="link"
              onClick={() => setMode({ kind: 'save', reason: null, step: 'email' })}
            >
              save your progress
            </button>
          </>
        )}{' '}
        ·{' '}
        {guest && confirmLeave ? (
          // A guest who signs out can't get back in: say so first.
          <>
            <span className="auth-message">this guest and its progress will be gone.</span>{' '}
            <button className="link" onClick={() => supabase.auth.signOut()}>
              sign out anyway
            </button>{' '}
            ·{' '}
            <button className="link" onClick={() => setConfirmLeave(false)}>
              stay
            </button>
          </>
        ) : (
          <button
            className="link"
            onClick={() => (guest ? setConfirmLeave(true) : supabase.auth.signOut())}
          >
            sign out
          </button>
        )}
      </p>
    </div>
  )
}