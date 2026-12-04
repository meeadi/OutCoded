import { useEffect, useState, type CSSProperties } from 'react'
import { createPortal } from 'react-dom'
import type { TourStep } from '../lib/tour'

type Props = {
  steps: TourStep[]
  onDone: (finished: boolean) => void // finished: true after the last stop, false when skipped
}

type Box = { top: number; left: number; width: number; height: number }

const PAD = 8 // space between the thing and the edge of the spotlight
const GUTTER = 16 // keep the bubble this far from the screen edges

// The spotlight tour: the page goes dark except for one thing at a time, with a speech
// bubble saying what it is. The spotlight springs from one stop to the next.
export default function Tour({ steps, onDone }: Props) {
  const [index, setIndex] = useState(0)
  const [hole, setHole] = useState<Box | null>(null)
  const step = steps[index]
  const last = index === steps.length - 1

  // Bring the stop into view, then follow it every frame (the page fades in,
  // phones rotate, the header shrinks on scroll).
  useEffect(() => {
    const target = document.querySelector(step.target)
    target?.scrollIntoView({ block: 'center', behavior: 'smooth' })
    let frame = 0
    let seen = ''
    const follow = () => {
      const r = document.querySelector(step.target)?.getBoundingClientRect()
      const key = r ? `${r.x | 0},${r.y | 0},${r.width | 0},${r.height | 0}` : ''
      if (key !== seen) {
        seen = key
        setHole(
          r
            ? {
                top: r.top - PAD,
                left: r.left - PAD,
                width: r.width + PAD * 2,
                height: r.height + PAD * 2,
              }
            : null,
        )
      }
      frame = requestAnimationFrame(follow)
    }
    frame = requestAnimationFrame(follow)
    return () => cancelAnimationFrame(frame)
  }, [step.target])

  // Arrows to move, Esc to skip. Enter presses the focused button. Nothing reaches the menu.
  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if (event.key === 'Tab' || event.key === 'Enter' || event.key === ' ') return
      event.stopPropagation()
      if (event.key === 'Escape') onDone(false)
      else if (event.key === 'ArrowRight') setIndex((i) => Math.min(i + 1, steps.length - 1))
      else if (event.key === 'ArrowLeft') setIndex((i) => Math.max(i - 1, 0))
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [onDone, steps.length])

  // The bubble goes under the spotlight if there's room, otherwise above it.
  const width = Math.min(320, window.innerWidth - GUTTER * 2)
  const below = !hole || hole.top + hole.height + 230 < window.innerHeight
  const center = hole ? hole.left + hole.width / 2 : window.innerWidth / 2
  const left = Math.min(Math.max(center - width / 2, GUTTER), window.innerWidth - width - GUTTER)
  const arrow = Math.min(Math.max(center - left, 22), width - 22)
  const bubble: CSSProperties = {
    width,
    left,
    ...(hole
      ? below
        ? { top: hole.top + hole.height + 16 }
        : { bottom: window.innerHeight - hole.top + 16 }
      : { top: '40%' }),
    ['--arrow' as string]: `${arrow}px`,
  }

  return createPortal(
    <div className="tour" role="dialog" aria-modal="true" aria-label="tour of outcoded">
      {hole ? <div className="tour-hole" style={hole} /> : <div className="tour-dim" />}
      <div key={index} className={`tour-bubble ${below ? 'below' : 'above'}`} style={bubble}>
        <p className="tour-count">
          {index + 1} / {steps.length}
        </p>
        <h3 className="tour-title">{step.title}</h3>
        <p className="tour-text">{step.text}</p>
        <div className="tour-actions">
          {!last && (
            <button className="link" onClick={() => onDone(false)}>
              skip tour
            </button>
          )}
          <span className="tour-spacer" />
          {index > 0 && (
            <button className="link" onClick={() => setIndex(index - 1)}>
              back
            </button>
          )}
          <button
            className="btn-primary tour-next"
            autoFocus
            onClick={() => (last ? onDone(true) : setIndex(index + 1))}
          >
            {last ? "let's go" : 'next →'}
          </button>
        </div>
      </div>
    </div>,
    document.body,
  )
}