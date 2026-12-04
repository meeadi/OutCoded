// Cards that lean towards the cursor, with a soft light that follows it.
// One listener for the whole page: whatever card the pointer is over gets
//   --mx, --my     where the pointer is on it (for the light, in index.css)
//   --tilt-axis    which way to lean
//   --tilt         how far
// Only on devices with a real mouse, and never with fx off.

const CARDS = '.mode:not(:disabled), .option:not(:disabled), .welcome-mode, .about-mode'
const MAX_DEG = 5

export function startTilt(): () => void {
  if (!window.matchMedia('(hover: hover) and (pointer: fine)').matches) return () => {}
  let current: HTMLElement | null = null

  function settle(card: HTMLElement) {
    card.style.setProperty('--tilt', '0deg')
  }

  function onMove(event: PointerEvent) {
    const card = (event.target as Element | null)?.closest<HTMLElement>(CARDS) ?? null
    if (current && current !== card) settle(current)
    current = card
    if (!card || document.documentElement.dataset.fx === 'off') return
    const box = card.getBoundingClientRect()
    const x = (event.clientX - box.left) / box.width // 0 (left) to 1 (right)
    const y = (event.clientY - box.top) / box.height
    card.style.setProperty('--mx', `${(x * 100).toFixed(1)}%`)
    card.style.setProperty('--my', `${(y * 100).toFixed(1)}%`)
    // Lean the side under the pointer away, like pressing on a card.
    const dx = x - 0.5
    const dy = y - 0.5
    card.style.setProperty('--tilt-axis', `${(-dy).toFixed(3)} ${dx.toFixed(3)} 0`)
    card.style.setProperty('--tilt', `${(Math.hypot(dx, dy) * 2 * MAX_DEG).toFixed(2)}deg`)
  }

  function onLeave() {
    if (current) settle(current)
    current = null
  }

  document.addEventListener('pointermove', onMove, { passive: true })
  document.addEventListener('pointerleave', onLeave)
  return () => {
    document.removeEventListener('pointermove', onMove)
    document.removeEventListener('pointerleave', onLeave)
  }
}