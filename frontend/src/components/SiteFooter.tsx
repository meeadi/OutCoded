import { useState } from 'react'
import { supabase } from '../lib/supabase'
import type { NavTarget } from './SideMenu'

type Props = {
  username: string
  guest: boolean
  showMenu: boolean // a way back to the menu, except on the menu itself and mid-match
  onNavigate: (target: NavTarget) => void
}

// The bar at the bottom of every page: who you're playing as, the way back to
// the menu, and signing out. (About and contact will live here too.)
export default function SiteFooter({ username, guest, showMenu, onNavigate }: Props) {
  const [confirmLeave, setConfirmLeave] = useState(false) // guests: "sure? this loses everything"

  return (
    <footer className="site-footer">
      <p className="footer-you">
        playing as{' '}
        <button className="link you" onClick={() => onNavigate('profile')}>
          {username}
        </button>
        {guest && (
          <>
            <span className="guest-tag">guest</span> ·{' '}
            <button className="link" onClick={() => onNavigate('save')}>
              save your progress
            </button>
          </>
        )}
      </p>
      <p className="footer-links">
          {!confirmLeave && (
          <>
            <button className="link" onClick={() => onNavigate('about')}>
              how it works
            </button>{' '}
            ·{' '}
          </>
        )}
        {showMenu && !confirmLeave && (
          <>
            <button className="link" onClick={() => onNavigate('menu')}>
              menu
            </button>{' '}
            ·{' '}
          </>
        )}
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
    </footer>
  )
}