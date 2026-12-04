import { useEffect, useRef } from 'react'
import type { ReactionDetail } from '../lib/effects'

const STARS = 380
const CRUISE = 0.0022 // how fast the stars come at you normally (depth per frame)

type Star = { x: number; y: number; z: number }

const spawn = (anywhere: boolean): Star => ({
  x: Math.random() * 2 - 1,
  y: Math.random() * 2 - 1,
  z: anywhere ? Math.random() : 1, // 1 is far away, 0 is right in your face
})

// Hyperspace: a 3D starfield drawn on a canvas. It cruises along; a right answer
// kicks it into warp (the stars stretch into streaks), a streak holds lightspeed
// longer, and a miss stalls it dead with a red flush. It only draws while the
// hyperspace theme is on, and stands still when fx is off.
export default function Starfield() {
  const canvas = useRef<HTMLCanvasElement>(null)

  useEffect(() => {
    const element = canvas.current
    const ctx = element?.getContext('2d')
    if (!element || !ctx) return
    const root = document.documentElement
    const stars = Array.from({ length: STARS }, () => spawn(true))
    let width = 0
    let height = 0
    let speed = CRUISE
    let boost = 0 // extra speed from a right answer, fading away
    let red = 0 // the red flush after a miss, fading away
    let frame = 0
    let last = performance.now()
    let drawnStill = false

    function resize() {
      const dpr = Math.min(window.devicePixelRatio || 1, 2)
      width = element!.clientWidth
      height = element!.clientHeight
      element!.width = width * dpr
      element!.height = height * dpr
      ctx!.setTransform(dpr, 0, 0, dpr, 0, 0)
      drawnStill = false
    }

    function onReact(event: Event) {
      const { kind, streak } = (event as CustomEvent<ReactionDetail>).detail
      if (kind === 'right') boost = 0.05
      else if (kind === 'streak') boost = 0.06 + Math.min(streak, 8) * 0.012
      else if (kind === 'win') boost = 0.16
      else {
        boost = 0
        speed = 0
        red = 1
      }
    }

    function draw(now: number) {
      frame = requestAnimationFrame(draw)
      if (root.dataset.theme !== 'hyperspace') {
        drawnStill = false
        return
      }
      // The scene was hidden until now (another theme, or the page still loading): measure up.
      if (element!.clientWidth !== width || element!.clientHeight !== height) resize()
      const still = root.dataset.fx === 'off'
      if (still && drawnStill) return
      const dt = Math.min((now - last) / 16.67, 3) // in 60 fps frames
      last = now

      boost *= Math.pow(0.975, dt)
      red *= Math.pow(0.97, dt)
      const goal = still ? 0 : CRUISE + boost
      speed += (goal - speed) * Math.min(1, 0.08 * dt)

      const cx = width / 2
      const cy = height / 2
      const focal = Math.max(width, height) * 0.5
      ctx!.clearRect(0, 0, width, height)
      ctx!.lineCap = 'round'

      for (const star of stars) {
        star.z -= speed * dt
        if (star.z <= 0.02) {
          Object.assign(star, spawn(false))
          continue
        }
        const x = cx + (star.x / star.z) * focal
        const y = cy + (star.y / star.z) * focal
        if (x < -50 || x > width + 50 || y < -50 || y > height + 50) {
          Object.assign(star, spawn(false))
          continue
        }
        // The tail: where the star was a moment ago. Long at warp, a dot when cruising.
        const tz = Math.min(1, star.z + speed * 7 + 0.002)
        const tx = cx + (star.x / tz) * focal
        const ty = cy + (star.y / tz) * focal
        const near = 1 - star.z
        const g = Math.round(220 - red * 170)
        ctx!.strokeStyle = `rgba(255, ${g}, ${Math.round(255 - red * 190)}, ${0.25 + near * 0.75})`
        ctx!.lineWidth = 0.4 + near * 2.2
        ctx!.beginPath()
        ctx!.moveTo(tx, ty)
        ctx!.lineTo(x, y)
        ctx!.stroke()
      }
      drawnStill = still
    }

    resize()
    window.addEventListener('resize', resize)
    window.addEventListener('outcoded:react', onReact)
    frame = requestAnimationFrame(draw)
    return () => {
      cancelAnimationFrame(frame)
      window.removeEventListener('resize', resize)
      window.removeEventListener('outcoded:react', onReact)
    }
  }, [])

  return <canvas ref={canvas} className="starfield" />
}