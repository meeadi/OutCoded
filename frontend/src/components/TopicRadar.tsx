import { useState } from 'react'
import type { TopicStat } from '../lib/api'

type Props = {
  topics: (TopicStat & { skill: number })[] // the rated topics, in order; at least 3
}

// Skill ratings this far apart fill the chart from centre to edge.
const LOW = 900
const HIGH = 2100
const RINGS = [1200, 1500, 1800]
const SIZE = 100 // radius in SVG units; labels sit outside it
const VIEW = { x: -205, y: -135, w: 410, h: 270 } // the SVG's box, with room for the names

const scale = (rating: number) => Math.max(0, Math.min(1, (rating - LOW) / (HIGH - LOW)))

// Long names go on two lines, split at the space nearest the middle
// ("dsa & complexity" -> "dsa &" / "complexity"), so they fit beside the chart.
function nameLines(name: string): string[] {
  if (name.length <= 10 || !name.includes(' ')) return [name]
  const spaces = [...name.matchAll(/ /g)].map((m) => m.index)
  const split = spaces.reduce((best, i) =>
    Math.abs(i - name.length / 2) < Math.abs(best - name.length / 2) ? i : best,
  )
  return [name.slice(0, split), name.slice(split + 1)]
}

// A skill "shape": one spoke per rated topic, further out = stronger. Like the
// rating chart, the shape is SVG and the points are HTML on top, so each one can
// carry a label: hover it, or tap it on a phone.
export default function TopicRadar({ topics }: Props) {
  const [active, setActive] = useState<number | null>(null) // tapped point (phones)
  const angle = (i: number) => (i / topics.length) * 2 * Math.PI - Math.PI / 2
  const at = (i: number, r: number) => ({
    x: Math.cos(angle(i)) * r * SIZE,
    y: Math.sin(angle(i)) * r * SIZE,
  })
  const ring = (r: number) =>
    topics
      .map((_, i) => at(i, r))
      .map((p) => `${p.x},${p.y}`)
      .join(' ')
  const shape = topics.map((t, i) => at(i, scale(t.skill)))
  // SVG coordinates -> percentages of the box, for placing the HTML points.
  const left = (x: number) => ((x - VIEW.x) / VIEW.w) * 100
  const top = (y: number) => ((y - VIEW.y) / VIEW.h) * 100

  return (
    <div className="radar">
      <div className="radar-plot">
        <svg
          viewBox={`${VIEW.x} ${VIEW.y} ${VIEW.w} ${VIEW.h}`}
          role="img"
          aria-label="skill by topic"
        >
          {RINGS.map((r) => (
            <polygon key={r} points={ring(scale(r))} className="radar-ring" />
          ))}
          <polygon points={ring(1)} className="radar-ring outer" />
          {topics.map((_, i) => {
            const end = at(i, 1)
            return (
              <line
                key={i}
                x1="0"
                y1="0"
                x2={end.x}
                y2={end.y}
                className={`radar-spoke ${active === i ? 'on' : ''}`}
              />
            )
          })}

          <polygon points={shape.map((p) => `${p.x},${p.y}`).join(' ')} className="radar-shape" />

          {topics.map((t, i) => {
            const p = at(i, 1.14)
            const cos = Math.cos(angle(i))
            const anchor = Math.abs(cos) < 0.2 ? 'middle' : cos > 0 ? 'start' : 'end'
            const lines = nameLines(t.name)
            return (
              <text
                key={t.id}
                x={p.x}
                y={p.y}
                textAnchor={anchor}
                dominantBaseline="middle"
                className={`radar-label ${active === i ? 'on' : ''}`}
              >
                {lines.map((line, n) => (
                  // Two lines: nudge the first up half a line, so the pair stays centred.
                  <tspan key={n} x={p.x} dy={n === 0 ? `${-(lines.length - 1) * 0.6}em` : '1.2em'}>
                    {line}
                  </tspan>
                ))}
              </text>
            )
          })}
        </svg>

        {topics.map((t, i) => {
          const x = left(shape[i].x)
          const accuracy = Math.round((t.correct / Math.max(1, t.answered)) * 100)
          // Keep the label inside the chart: points on the right open it leftwards.
          const side = x > 62 ? 'tip-left' : x < 38 ? 'tip-right' : ''
          return (
            <button
              key={t.id}
              className={`radar-dot ${active === i ? 'on' : ''}`}
              style={{ left: `${x}%`, top: `${top(shape[i].y)}%` }}
              onClick={() => setActive(active === i ? null : i)}
              aria-label={`${t.name}: skill ${Math.round(t.skill)}, ${accuracy}% right, ${t.solved} of ${t.total} solved`}
            >
              <span className={`bar-tip radar-tip ${side}`}>
                <strong>{t.name}</strong>
                <span>
                  skill {Math.round(t.skill)} · {accuracy}% right
                </span>
                <span>
                  {t.solved}/{t.total} solved · {t.answered} answered
                </span>
              </span>
            </button>
          )
        })}
      </div>
    </div>
  )
}