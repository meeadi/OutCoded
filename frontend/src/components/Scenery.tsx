import type { CSSProperties } from 'react'
import ArcadeFx from './ArcadeFx'
import ComicFx from './ComicFx'
import Starfield from './Starfield'

// The moving scenery behind animated themes. Every scene is always in the page
// but hidden unless its theme is active (see index.css), so hovering a theme in
// the picker previews its scenery too. fx off freezes all of it.

// Pseudo-random but stable numbers (the same every render), so particles
// don't jump around when React re-renders.
function rand(i: number, salt: number): number {
  const x = Math.sin(i * 12.9898 + salt * 78.233) * 43758.5453
  return x - Math.floor(x)
}

type Range = [number, number]

function between([min, max]: Range, t: number): number {
  return min + (max - min) * t
}

type ParticlesProps = {
  kind: string
  count: number
  seconds: Range // how long one trip across the screen takes
  size: Range // px
  sway?: Range // px of side-to-side drift
}

function Particles({ kind, count, seconds, size, sway = [0, 0] }: ParticlesProps) {
  return Array.from({ length: count }, (_, i) => {
    const duration = between(seconds, rand(i, 1))
    const style = {
      '--x': `${rand(i, 2) * 100}%`,
      '--y': `${rand(i, 3) * 100}%`,
      '--d': `${duration.toFixed(2)}s`,
      '--delay': `${(-rand(i, 4) * duration).toFixed(2)}s`, // start mid-trip, so the scene is full at once
      '--s': `${between(size, rand(i, 5)).toFixed(1)}px`,
      '--sway': `${between(sway, rand(i, 6)).toFixed(0)}px`,
    } as CSSProperties
    return (
      <span key={i} className={`p ${kind}`} style={style}>
        <span />
      </span>
    )
  })
}

const vars = (values: Record<string, string | number>) => values as CSSProperties

// A gear outline for the blueprint theme: square teeth around a circle.
function gearPath(teeth: number, outer: number, inner: number): string {
  const points: string[] = []
  const step = (Math.PI * 2) / (teeth * 4)
  for (let i = 0; i < teeth * 4; i++) {
    const r = i % 4 < 2 ? outer : inner
    points.push(`${(Math.cos(i * step) * r).toFixed(1)},${(Math.sin(i * step) * r).toFixed(1)}`)
  }
  return `M${points.join(' L')} Z`
}
const GEAR = gearPath(12, 46, 38)

// An origami crane: a wing, a body with its neck and tail, and one darker fold.
function Crane({ className, style }: { className: string; style?: CSSProperties }) {
  return (
    <svg className={className} style={style} viewBox="0 0 100 60">
      <polygon className="crane-wing" points="38,30 56,0 62,30" />
      <polygon className="crane-body" points="0,20 38,30 62,30 100,12 70,38 46,42" />
      <polygon className="crane-fold" points="38,30 62,30 46,42" />
    </svg>
  )
}

const JELLIES = [
  { x: '10%', y: '28%', hue: 185, size: 1, d: 14, deep: false },
  { x: '80%', y: '18%', hue: 300, size: 0.8, d: 18, deep: false },
  { x: '66%', y: '64%', hue: 200, size: 1.2, d: 16, deep: false },
  { x: '28%', y: '70%', hue: 270, size: 0.7, d: 20, deep: true },
  { x: '90%', y: '50%', hue: 160, size: 0.9, d: 15, deep: true },
  { x: '44%', y: '12%', hue: 320, size: 0.6, d: 22, deep: true },
]

const CHALK = [
  { text: 'O(n log n)', x: '6%', y: '18%', r: -6 },
  { text: 'x = x + 1', x: '74%', y: '12%', r: 4 },
  { text: 'for i in range(n):', x: '8%', y: '78%', r: 3 },
  { text: '2¹⁰ = 1024', x: '78%', y: '80%', r: -4 },
  { text: 'a == b ?', x: '84%', y: '46%', r: 8 },
]

const CRANES = [
  { y: '14%', d: 70, delay: -10, color: '#f4a6a0', size: 1 },
  { y: '32%', d: 95, delay: -60, color: '#9fc6e7', size: 0.7 },
  { y: '58%', d: 80, delay: -35, color: '#f6d28b', size: 0.85 },
  { y: '76%', d: 110, delay: -80, color: '#b8d8b0', size: 0.6 },
  { y: '22%', d: 120, delay: -95, color: '#d4b8e8', size: 0.55 },
]

const STONES = [
  { x: '14%', y: '24%', w: 120, h: 80 },
  { x: '82%', y: '30%', w: 90, h: 64 },
  { x: '72%', y: '78%', w: 140, h: 90 },
]

export default function Scenery() {
  return (
    <div className="backdrop" aria-hidden="true">
      <div className="scene scene-sunset">
        <span className="sun" />
        <Particles kind="cloud" count={5} seconds={[90, 160]} size={[180, 340]} />
        <span className="ridge far" />
        <span className="ridge near" />
      </div>

      <div className="scene scene-aurora">
        <Particles kind="star" count={45} seconds={[2, 6]} size={[1, 2.6]} />
        <span className="ribbon r1" />
        <span className="ribbon r2" />
        <span className="ribbon r3" />
      </div>

      <div className="scene scene-lofi">
        <span className="lamp" />
        <Particles kind="rain" count={70} seconds={[0.55, 0.95]} size={[12, 26]} />
        <Particles kind="trickle" count={8} seconds={[7, 14]} size={[3, 6]} />
      </div>

      <div className="scene scene-sakura">
        <Particles kind="petal" count={24} seconds={[10, 18]} size={[10, 16]} sway={[25, 70]} />
      </div>

      <div className="scene scene-deepsea">
        <span className="beam b1" />
        <span className="beam b2" />
        <span className="beam b3" />
        <span className="beam b4" />
        <Particles kind="bubble" count={24} seconds={[9, 18]} size={[3, 9]} sway={[4, 14]} />
      </div>

      {/* The five that react to the game (effects.ts sets data-react and --streak). */}
      <div className="scene scene-inferno">
        <span className="fire-glow" />
        <span className="heat" />
        <div className="embers">
          <Particles kind="ember" count={36} seconds={[6, 12]} size={[2, 5]} sway={[10, 40]} />
        </div>
        {/* Only show up once you're on a streak. */}
        <div className="embers hot">
          <Particles kind="ember" count={34} seconds={[3, 6]} size={[3, 7]} sway={[15, 50]} />
        </div>
        <span className="smoke" />
      </div>

      <div className="scene scene-arcade">
        <Particles kind="pixel" count={40} seconds={[1.5, 4]} size={[2, 4]} />
        <span className="arcade-floor" />
      </div>

      <div className="scene scene-cyberpunk">
        <span className="cyber-haze" />
        <span className="neon-sign">アウトコード</span>
        <span className="glitch-bar g1" />
        <span className="glitch-bar g2" />
        <span className="glitch-bar g3" />
        <span className="scan-sweep" />
        <span className="tear" />
      </div>

      <div className="scene scene-hyperspace">
        <Starfield />
        <span className="warp-glow" />
        <span className="stall" />
      </div>

      <div className="scene scene-velvet">
        <span className="silk s1" />
        <span className="silk s2" />
        <span className="silk s3" />
        <div className="dust-layer">
          <Particles kind="dust" count={34} seconds={[18, 36]} size={[1.5, 3.5]} sway={[10, 30]} />
        </div>
        <span className="velvet-shine" />
        <span className="velvet-dim" />
      </div>

      <div className="scene scene-storm">
        <span className="storm-sun" />
        <div className="storm-clouds">
          <Particles kind="stormcloud" count={7} seconds={[60, 120]} size={[320, 560]} />
        </div>
        <div className="storm-rain">
          <Particles kind="rain" count={90} seconds={[0.45, 0.75]} size={[14, 30]} />
        </div>
        <svg className="bolt" viewBox="0 0 100 300" preserveAspectRatio="none">
          <polyline points="58,0 42,88 64,94 34,186 60,192 28,300" />
        </svg>
        <span className="storm-flash" />
      </div>

      <div className="scene scene-abyss">
        <Particles kind="plankton" count={40} seconds={[14, 30]} size={[1.5, 3]} sway={[8, 20]} />
        {JELLIES.map((j) => (
          <span
            key={j.x + j.y}
            className={`jelly ${j.deep ? 'deep' : ''}`}
            style={vars({ '--x': j.x, '--y': j.y, '--hue': j.hue, '--size': j.size, '--d': `${j.d}s` })}
          >
            <span className="bell" />
            <span className="tentacles" />
          </span>
        ))}
        <span className="abyss-pulse" />
        <span className="abyss-dark" />
      </div>

      <div className="scene scene-chalkboard">
        <span className="chalk-smudge" />
        {CHALK.map((c) => (
          <span
            key={c.text}
            className="chalk-ghost"
            style={vars({ '--x': c.x, '--y': c.y, '--r': `${c.r}deg` })}
          >
            {c.text}
          </span>
        ))}
        <svg className="chalk-mark tick" viewBox="0 0 120 100">
          <path d="M10 55 L45 88 L110 10" />
        </svg>
        <svg className="chalk-mark cross" viewBox="0 0 100 100">
          <path d="M15 15 L85 85 M85 15 L15 85" />
        </svg>
        <svg className="chalk-mark star" viewBox="0 0 100 100">
          <path d="M50 5 L61 38 L95 38 L67 58 L78 92 L50 71 L22 92 L33 58 L5 38 L39 38 Z" />
        </svg>
        <span className="chalk-dust" />
      </div>

      <div className="scene scene-blueprint">
        <svg className="bp-ambient" viewBox="-50 -50 100 100">
          <path d={GEAR} />
          <circle r="12" />
        </svg>
        <svg className="bp-compass" viewBox="0 0 220 200">
          <circle cx="100" cy="100" r="80" />
          <line x1="100" y1="100" x2="180" y2="100" />
          <text x="128" y="92">R 80</text>
        </svg>
        <svg className="bp-gear" viewBox="-50 -50 100 100">
          <path d={GEAR} />
          <circle r="12" />
          <line x1="-50" y1="0" x2="50" y2="0" />
          <line x1="0" y1="-50" x2="0" y2="50" />
        </svg>
        <span className="bp-revise">REVISE</span>
      </div>

      <div className="scene scene-comic">
        <span className="comic-lines" />
      </div>

      <div className="scene scene-zen">
        {STONES.map((st) => (
          <span
            key={st.x}
            className="stone"
            style={vars({ '--x': st.x, '--y': st.y, '--w': `${st.w}px`, '--h': `${st.h}px` })}
          />
        ))}
        {[0, 1, 2, 3, 4].map((i) => (
          <span key={i} className="ripple" style={vars({ '--i': i })} />
        ))}
        <span className="zen-scratch" />
      </div>

      <div className="scene scene-origami">
        {CRANES.map((c) => (
          <Crane
            key={c.y + c.d}
            className="crane drifting"
            style={vars({
              '--y': c.y,
              '--d': `${c.d}s`,
              '--delay': `${c.delay}s`,
              '--paper': c.color,
              '--size': c.size,
            })}
          />
        ))}
        <Crane className="crane launch" style={vars({ '--paper': '#e07a5f' })} />
        {['#f4a6a0', '#9fc6e7', '#f6d28b', '#b8d8b0', '#d4b8e8'].map((color, i) => (
          <Crane key={color} className="crane flock" style={vars({ '--paper': color, '--i': i })} />
        ))}
        <span className="paper-ball" />
      </div>

      <div className="scene scene-sunrise">
        <span className="sky-day" />
        <span className="sky-night" />
        <span className="dawn-sun" />
        <Particles kind="puff" count={6} seconds={[70, 130]} size={[160, 300]} />
        <span className="dawn-cloud" />
      </div>

      <ArcadeFx />
      <ComicFx />
    </div>
  )
}