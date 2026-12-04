import { useEffect, useState } from 'react'

type Props = {
  to: number
  decimals?: number
  suffix?: string
  ms?: number
}

// A number that counts up from zero when it appears (and lands exactly on `to`).
// With fx off it just shows the number.
export default function CountUp({ to, decimals = 0, suffix = '', ms = 900 }: Props) {
  const [shown, setShown] = useState(0)
  const still = document.documentElement.dataset.fx === 'off'

  useEffect(() => {
    if (still) return
    let frame = 0
    const start = performance.now()
    const tick = (now: number) => {
      const t = Math.min(1, (now - start) / ms)
      setShown(to * (1 - Math.pow(1 - t, 3))) // fast at first, easing into place
      if (t < 1) frame = requestAnimationFrame(tick)
    }
    frame = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(frame)
  }, [to, ms, still])

  return (
    <>
      {(still ? to : shown).toFixed(decimals)}
      {suffix}
    </>
  )
}