import { useEffect, useRef, useState } from 'react'

type Props = {
  onTour: () => void
  onBack: () => void
}

const LIMIT_S = 20 // the example question's timer
const pointsFor = (seconds: number) => 500 + Math.round(500 * (1 - seconds / LIMIT_S))

// "How it works": the rules, in plain words. Sections slide in as you scroll to them.
export default function About({ onTour, onBack }: Props) {
  const page = useRef<HTMLDivElement>(null)
  const [seconds, setSeconds] = useState(4)

  useEffect(() => {
    const sections = page.current?.querySelectorAll('.about-section') ?? []
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) {
            entry.target.classList.add('in')
            observer.unobserve(entry.target)
          }
        }
      },
      { threshold: 0.15 },
    )
    sections.forEach((s) => observer.observe(s))
    return () => observer.disconnect()
  }, [])

  const points = pointsFor(seconds)

  return (
    <div className="about" ref={page}>
      <header className="about-hero">
        <p className="practice-label">how it works</p>
        <h2 className="about-title glitch" data-text="read code. predict. outcode.">
          read code. predict. outcode.
        </h2>
        <p className="about-lead">
          everything you need to know, minus the fine print (there is no fine print).
        </p>
      </header>

      <section className="about-section">
        <h3>the game</h3>
        <p>
          you get a snippet of code and four answers. one of them is what the code actually prints.
          no compiler, no googling: just you reading the code. python, javascript, sql, java, c,
          git, and more.
        </p>
      </section>

      <section className="about-section">
        <h3>points</h3>
        <p>
          right answers score. fast right answers score more. drag the slider to answer this
          question faster or slower:
        </p>
        <div className="about-points">
          <label className="about-slider">
            <span>
              answered in <strong>{seconds.toFixed(1)}s</strong> of {LIMIT_S}s
            </span>
            <input
              type="range"
              min={0}
              max={LIMIT_S}
              step={0.5}
              value={seconds}
              onChange={(e) => setSeconds(Number(e.target.value))}
            />
          </label>
          <p className="about-points-total">
            <span key={points} className="about-points-num">
              {points}
            </span>{' '}
            points
          </p>
          <div className="about-points-bar">
            <span className="about-points-base">500 for being right</span>
            <span className="about-points-bonus" style={{ width: `${(points - 500) / 10}%` }}>
              +{points - 500}
            </span>
          </div>
        </div>
        <p className="about-small">
          rooms score 500 + up to 500 for speed, code-offs 100 + up to 100. wrong or out of time:
          zero.
        </p>
      </section>

      <section className="about-section">
        <h3>your rating</h3>
        <p>
          everyone starts at <strong>1500 ± 350</strong>. the ± is how sure we are about you. it
          shrinks as you play. ranked code-offs move your rating with glicko-2 (the same family of
          maths chess uses): beat someone rated higher and you climb fast.
        </p>
        <p>
          questions have ratings too. a "hard" question is simply one that beats strong players.
          practice never touches your rating, but it does help us rate the questions.
        </p>
      </section>

      <section className="about-section">
        <h3>ways to play</h3>
        <div className="about-modes">
          <div className="about-mode">
            <strong>practice</strong>
            <span>
              rush (10 against the clock), blitz (60 seconds), survival (until your first miss),
              zen (no timer), review (your mistakes, until they stick).
            </span>
          </div>
          <div className="about-mode">
            <strong>ranked code-off</strong>
            <span>matched with someone near your rating. 5 rounds, head to head, rated.</span>
          </div>
          <div className="about-mode">
            <strong>vs a friend</strong>
            <span>send a link, show a QR code, or tell them the code. 5 rounds, no rating.</span>
          </div>
          <div className="about-mode">
            <strong>rooms</strong>
            <span>
              up to 50 players on one big screen. free-for-all, or team battle: tabs vs spaces.
              a team's score is its average, so five sharp players can beat seven.
            </span>
          </div>
        </div>
      </section>

      <section className="about-section">
        <h3>guests</h3>
        <p>
          jump in with just a name. you can play everything except ranked. save your progress with
          an email whenever you like and it all comes with you. sign out as a guest, though, and
          it's gone.
        </p>
      </section>

      <section className="about-section">
        <h3>fair play</h3>
        <p>
          switching tabs mid-question gets noticed, and in a code-off your opponent sees you're
          away. answers faster than anyone could read the code get flagged for a human to look at.
          never an automatic ban: a false accusation is worse than a cheater.
        </p>
      </section>

      <section className="about-section">
        <h3>keys</h3>
        <p className="about-keys">
          <kbd>1</kbd>–<kbd>4</kbd> pick an answer or a mode · <kbd>enter</kbd> start or next ·{' '}
          <kbd>esc</kbd> back
        </p>
      </section>

      <section className="about-section about-made">
        <p>
          made for fun by aditya.{' '}
          <a href="https://github.com/meeadi/OutCoded" target="_blank" rel="noreferrer">
            the code is on github
          </a>
          .
        </p>
      </section>

      <div className="about-actions">
        <button className="btn-primary" onClick={onTour}>
          take the tour
        </button>
        <button className="link" onClick={onBack}>
          ← menu
        </button>
      </div>
    </div>
  )
}