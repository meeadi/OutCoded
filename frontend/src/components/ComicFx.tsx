import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import type { Reaction, ReactionDetail } from '../lib/effects'

type Pop = { id: number; kind: Reaction; text: string; tilt: number }

const HITS = ['POW!', 'ZAP!', 'BAM!', 'WHAM!', 'BOOM!']

function textFor(kind: Reaction, id: number): string {
  if (kind === 'right') return HITS[id % HITS.length]
  if (kind === 'streak') return 'KA-BOOM!'
  if (kind === 'win') return 'KAPOW!!'
  return 'oof.'
}

// Comic: a starburst with a sound effect slams onto the page when something happens.
// A miss gets a sad little grey cloud instead. Only while the comic theme is on.
export default function ComicFx() {
  const [pops, setPops] = useState<Pop[]>([])

  useEffect(() => {
    let next = 0
    const timers = new Set<ReturnType<typeof setTimeout>>()
    function onReact(event: Event) {
      if (document.documentElement.dataset.theme !== 'comic') return
      const { kind } = (event as CustomEvent<ReactionDetail>).detail
      const id = ++next
      const pop = { id, kind, text: textFor(kind, id), tilt: id % 2 ? -8 : 7 }
      setPops((current) => [...current.slice(-1), pop])
      const timer = setTimeout(() => {
        timers.delete(timer)
        setPops((current) => current.filter((p) => p.id !== id))
      }, 1300)
      timers.add(timer)
    }
    window.addEventListener('outcoded:react', onReact)
    return () => {
      window.removeEventListener('outcoded:react', onReact)
      timers.forEach(clearTimeout)
    }
  }, [])

  return createPortal(
    <div className="comic-layer" aria-hidden="true">
      {pops.map((pop) => (
        <div key={pop.id} className={`comic-pop ${pop.kind}`} style={{ rotate: `${pop.tilt}deg` }}>
          <span className="comic-burst outline" />
          <span className="comic-burst" />
          <span className="comic-word">{pop.text}</span>
        </div>
      ))}
    </div>,
    document.body,
  )
}