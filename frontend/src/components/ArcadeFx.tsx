import { useEffect, useState, type CSSProperties } from 'react'
import { createPortal } from 'react-dom'
import type { Reaction, ReactionDetail } from '../lib/effects'

type Pop = { id: number; kind: Reaction; text: string }

const COINS = [-90, -55, -20, 20, 55, 90] // where each coin flies, sideways (px)

function textFor(kind: Reaction, streak: number): string {
  if (kind === 'right') return '+100'
  if (kind === 'streak') return `COMBO x${streak}!`
  if (kind === 'win') return 'YOU WIN!'
  return 'MISS!'
}

// Arcade: big pixel words pop up over the game when something happens, and right
// answers spill coins. Only while the arcade theme is on.
export default function ArcadeFx() {
  const [pops, setPops] = useState<Pop[]>([])

  useEffect(() => {
    let next = 0
    const timers = new Set<ReturnType<typeof setTimeout>>()
    function onReact(event: Event) {
      if (document.documentElement.dataset.theme !== 'arcade') return
      const { kind, streak } = (event as CustomEvent<ReactionDetail>).detail
      const pop = { id: ++next, kind, text: textFor(kind, streak) }
      setPops((current) => [...current.slice(-2), pop])
      const timer = setTimeout(() => {
        timers.delete(timer)
        setPops((current) => current.filter((p) => p.id !== pop.id))
      }, 1500)
      timers.add(timer)
    }
    window.addEventListener('outcoded:react', onReact)
    return () => {
      window.removeEventListener('outcoded:react', onReact)
      timers.forEach(clearTimeout)
    }
  }, [])

  return createPortal(
    <div className="arcade-layer" aria-hidden="true">
      {pops.map((pop) => (
        <div key={pop.id} className={`arcade-pop ${pop.kind}`}>
          <span className="arcade-text">{pop.text}</span>
          {pop.kind !== 'wrong' &&
            COINS.map((dx, i) => (
              <span
                key={dx}
                className="coin"
                style={{ '--dx': `${dx}px`, '--i': i } as CSSProperties}
              />
            ))}
        </div>
      ))}
    </div>,
    document.body,
  )
}