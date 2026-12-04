import { useEffect, useRef, useState, type CSSProperties } from 'react'
import { createPortal } from 'react-dom'

type Props = {
  onTour: () => void // "show me around": on to the spotlight tour
  onDone: () => void // skipped
}

const SLIDES = 3

// First visit: three quick animated slides, then an offer to show you around.
// Arrow keys or swipes to move, Esc to skip.
export default function Welcome({ onTour, onDone }: Props) {
  const [slide, setSlide] = useState(0)
  const [direction, setDirection] = useState<'next' | 'back'>('next')
  const swipeStart = useRef<number | null>(null)
  const card = useRef<HTMLDivElement>(null)

  function go(to: number) {
    if (to < 0 || to >= SLIDES) return
    setDirection(to > slide ? 'next' : 'back')
    setSlide(to)
  }

  // Keys go to the welcome, not the menu behind it (no starting practice with a stray "1").
  // Enter and space are left alone: they press whichever button has focus.
  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if (event.key === 'Tab' || event.key === 'Enter' || event.key === ' ') return
      event.stopPropagation()
      if (event.key === 'Escape') onDone()
      else if (event.key === 'ArrowRight') {
        setDirection('next')
        setSlide((s) => Math.min(s + 1, SLIDES - 1))
      } else if (event.key === 'ArrowLeft') {
        setDirection('back')
        setSlide((s) => Math.max(s - 1, 0))
      }
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [onDone])

  // Keep focus on the main button as the slides change, so Enter always moves on.
  useEffect(() => {
    card.current?.querySelector<HTMLButtonElement>('.welcome-next')?.focus()
  }, [slide])

  const last = slide === SLIDES - 1

  return createPortal(
    <div className="welcome" role="dialog" aria-modal="true" aria-label="welcome to outcoded">
      <div
        className="welcome-card"
        ref={card}
        onPointerDown={(e) => (swipeStart.current = e.clientX)}
        onPointerUp={(e) => {
          if (swipeStart.current === null) return
          const moved = e.clientX - swipeStart.current
          swipeStart.current = null
          if (Math.abs(moved) > 60) go(slide + (moved < 0 ? 1 : -1))
        }}
      >
        <button className="link welcome-skip" onClick={onDone}>
          skip
        </button>

        <div key={slide} className={`welcome-slide ${direction}`}>
          {slide === 0 && <PredictSlide />}
          {slide === 1 && <PointsSlide />}
          {slide === 2 && <ModesSlide />}
        </div>

        <div className="welcome-nav">
          <button className="link" onClick={() => go(slide - 1)} disabled={slide === 0}>
            ← back
          </button>
          <div className="welcome-dots">
            {Array.from({ length: SLIDES }, (_, i) => (
              <button
                key={i}
                className={`welcome-dot ${i === slide ? 'on' : ''}`}
                onClick={() => go(i)}
                aria-label={`slide ${i + 1} of ${SLIDES}`}
                aria-current={i === slide}
              />
            ))}
          </div>
          {last ? (
            <button className="btn-primary welcome-next" onClick={onTour}>
              show me around
            </button>
          ) : (
            <button className="btn-primary welcome-next" onClick={() => go(slide + 1)}>
              next →
            </button>
          )}
        </div>
        {last && (
          <button className="link welcome-later" onClick={onDone}>
            nah, i'll figure it out
          </button>
        )}
      </div>
    </div>,
    document.body,
  )
}

// A title that glitches in.
function Title({ text }: { text: string }) {
  return (
    <h2 className="welcome-title glitch" data-text={text}>
      {text}
    </h2>
  )
}

const vars = (values: Record<string, string | number>) => values as CSSProperties

const CODE = ['nums = (x * x for x in range(4))', 'print(sum(nums), sum(nums))']
const OPTIONS = ['14 14', 'TypeError', '14 0', '6 6']

// Slide 1: the code types itself out, the answers drop in, the right one lights up.
function PredictSlide() {
  return (
    <>
      <Title text="predict the output." />
      <p className="welcome-sub">a snippet, four answers. no compiler, no googling. just you.</p>
      <pre className="welcome-code">
        {CODE.map((line, i) => (
          <span
            key={line}
            className="type-line"
            style={vars({ '--n': line.length, '--start': i === 0 ? '0.5s' : '1.9s' })}
          >
            {line}
          </span>
        ))}
      </pre>
      <div className="welcome-options">
        {OPTIONS.map((option, i) => (
          <span
            key={option}
            className={`welcome-option ${option === '14 0' ? 'right' : ''}`}
            style={vars({ '--i': i })}
          >
            <span className="option-key">{i + 1}</span>
            {option}
            {option === '14 0' && <span className="welcome-plus">+987</span>}
          </span>
        ))}
      </div>
      <p className="welcome-why">generators run out. the second sum gets nothing.</p>
    </>
  )
}

const RACE = [
  { who: 'you', time: '1.8s', points: 955 },
  { who: 'your friend', time: '9.0s', points: 775 },
  { who: 'that one guy', time: 'wrong', points: 0 },
]

// Slide 2: three answers race; faster and right wins.
function PointsSlide() {
  return (
    <>
      <Title text="fast and right wins." />
      <p className="welcome-sub">
        a right answer gets you points. a right answer <em>fast</em> gets you way more.
      </p>
      <div className="welcome-race">
        {RACE.map((r, i) => (
          <div
            key={r.who}
            className={`race-row ${r.points ? '' : 'wrong'}`}
            style={vars({ '--i': i, '--w': `${r.points / 10}%` })}
          >
            <span className="race-who">
              {r.who} <span className="race-time">{r.time}</span>
            </span>
            <span className="race-track">
              <span className="race-fill" />
            </span>
            <span className="race-points">{r.points ? r.points : '✗ 0'}</span>
          </div>
        ))}
      </div>
      <p className="welcome-sub welcome-late">
        ranked works like chess: beat someone better than you and your rating jumps.
      </p>
    </>
  )
}

const MODES = [
  {
    name: 'practice',
    text: 'rush, blitz, survival, zen. no pressure.',
    from: ['-140px', '-90px', '-14deg'],
  },
  {
    name: 'ranked',
    text: 'matched at your level. rating on the line.',
    from: ['140px', '-90px', '12deg'],
  },
  {
    name: 'vs a friend',
    text: 'a link or a QR code. five rounds.',
    from: ['-140px', '90px', '10deg'],
  },
  { name: 'rooms', text: 'up to 50 people. tabs vs spaces.', from: ['140px', '90px', '-12deg'] },
]

// Slide 3: the four ways to play fly in from the corners.
function ModesSlide() {
  return (
    <>
      <Title text="play your way." />
      <div className="welcome-modes">
        {MODES.map((m, i) => (
          <div
            key={m.name}
            className="welcome-mode"
            style={vars({ '--i': i, '--x': m.from[0], '--y': m.from[1], '--r': m.from[2] })}
          >
            <span className="welcome-mode-name">{m.name}</span>
            <span className="welcome-mode-text">{m.text}</span>
          </div>
        ))}
      </div>
    </>
  )
}