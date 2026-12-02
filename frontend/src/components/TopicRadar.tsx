import type { TopicStat } from '../lib/api'

type Props = {
  topics: (TopicStat & { skill: number })[] // the rated topics, in order; at least 3
}

// Skill ratings this far apart fill the chart from centre to edge.
const LOW = 900
const HIGH = 2100
const RINGS = [1200, 1500, 1800]
const SIZE = 100 // radius in SVG units; labels sit outside it

const scale = (rating: number) => Math.max(0, Math.min(1, (rating - LOW) / (HIGH - LOW)))

// A skill "shape": one spoke per rated topic, further out = stronger.
export default function TopicRadar({ topics }: Props) {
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

  return (
    <div className="radar">
      <svg viewBox="-175 -130 350 260" role="img" aria-label="skill by topic">
        {RINGS.map((r) => (
          <polygon key={r} points={ring(scale(r))} className="radar-ring" />
        ))}
        <polygon points={ring(1)} className="radar-ring outer" />
        {topics.map((_, i) => {
          const end = at(i, 1)
          return <line key={i} x1="0" y1="0" x2={end.x} y2={end.y} className="radar-spoke" />
        })}

        <polygon points={shape.map((p) => `${p.x},${p.y}`).join(' ')} className="radar-shape" />
        {topics.map((t, i) => (
          <circle key={t.id} cx={shape[i].x} cy={shape[i].y} r="3.5" className="radar-dot">
            <title>
              {t.name}: {Math.round(t.skill)}
            </title>
          </circle>
        ))}

        {topics.map((t, i) => {
          const p = at(i, 1.14)
          const cos = Math.cos(angle(i))
          const anchor = Math.abs(cos) < 0.2 ? 'middle' : cos > 0 ? 'start' : 'end'
          return (
            <text
              key={t.id}
              x={p.x}
              y={p.y}
              textAnchor={anchor}
              dominantBaseline="middle"
              className="radar-label"
            >
              {t.name}
            </text>
          )
        })}
      </svg>
    </div>
  )
}