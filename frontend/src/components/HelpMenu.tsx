import { useEffect, useRef, useState } from 'react'
import type { NavTarget } from './SideMenu'

type Props = {
  inMatch: boolean // mid-match, leaving would forfeit: no tour then
  onNavigate: (target: NavTarget) => void
}

// The "?" in the header: replay the tour, or read how it all works.
export default function HelpMenu({ inMatch, onNavigate }: Props) {
  const [open, setOpen] = useState(false)
  const root = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!open) return
    function onPointerDown(event: PointerEvent) {
      if (!root.current?.contains(event.target as Node)) setOpen(false)
    }
    function onKey(event: KeyboardEvent) {
      if (event.key !== 'Escape') return
      event.stopPropagation()
      setOpen(false)
      root.current?.querySelector<HTMLButtonElement>('.help-button')?.focus()
    }
    document.addEventListener('pointerdown', onPointerDown)
    window.addEventListener('keydown', onKey, true)
    return () => {
      document.removeEventListener('pointerdown', onPointerDown)
      window.removeEventListener('keydown', onKey, true)
    }
  }, [open])

  function choose(target: NavTarget) {
    setOpen(false)
    onNavigate(target)
  }

  return (
    <div className="help" ref={root}>
      <button
        className="help-button"
        aria-label="help"
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      >
        ?
      </button>
      <div className={`help-menu ${open ? 'open' : ''}`} role="menu">
        {inMatch ? (
          <p className="help-note">finish your match first. leaving now forfeits it.</p>
        ) : (
          <>
            <button
              role="menuitem"
              tabIndex={open ? 0 : -1}
              className="help-item"
              onClick={() => choose('tour')}
            >
              <span className="help-item-name">take the tour</span>
              <span className="help-item-hint">the 30-second version</span>
            </button>
            <button
              role="menuitem"
              tabIndex={open ? 0 : -1}
              className="help-item"
              onClick={() => choose('about')}
            >
              <span className="help-item-name">how it works</span>
              <span className="help-item-hint">rules, points, ratings</span>
            </button>
          </>
        )}
        <p className="help-keys">
          <kbd>1</kbd>–<kbd>4</kbd> pick · <kbd>enter</kbd> go · <kbd>esc</kbd> back
        </p>
      </div>
    </div>
  )
}