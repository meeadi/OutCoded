import { useCallback, useEffect, useState } from 'react'
import { api, ApiError } from '../lib/api'

type State =
  | { kind: 'idle' }
  | { kind: 'loading' }
  | { kind: 'done'; text: string; remaining: number }
  | { kind: 'error'; message: string; retry: boolean }

// After a wrong answer in practice: ask Claude why that pick was tempting.
// Give it key={attemptId} so it starts fresh for every question.
export default function WhyWrong({ attemptId }: { attemptId: string }) {
  const [state, setState] = useState<State>({ kind: 'idle' })
  const canAsk = state.kind === 'idle' || (state.kind === 'error' && state.retry)

  const ask = useCallback(async () => {
    setState({ kind: 'loading' })
    try {
      const { text, remaining } = await api.explainMistake(attemptId)
      setState({ kind: 'done', text, remaining })
    } catch (error) {
      const status = error instanceof ApiError ? error.status : 0
      setState({
        kind: 'error',
        message:
          error instanceof ApiError ? error.message.toLowerCase() : "couldn't reach the server.",
        retry: status === 0 || status === 502, // a hiccup, not a limit
      })
    }
  }, [attemptId])

  // Keyboard: W asks (Enter is already "next question").
  useEffect(() => {
    if (!canAsk) return
    function onKey(event: KeyboardEvent) {
      if (event.key === 'w' || event.key === 'W') ask()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [canAsk, ask])

  if (state.kind === 'done') {
    return (
      <div className="why-wrong" role="status">
        <p className="why-wrong-text">{state.text}</p>
        <p className="why-wrong-meta">explained by AI · {state.remaining} left today</p>
      </div>
    )
  }

  return (
    <div className="why-wrong-ask">
      {canAsk && (
        <button className="link why-wrong-button" onClick={ask}>
          {state.kind === 'error' ? 'try again' : 'why was I wrong?'} <kbd>w</kbd>
        </button>
      )}
      {state.kind === 'loading' && (
        <span className="why-wrong-loading" role="status">
          thinking
          <span className="waiting-dots" aria-hidden="true">
            <span>.</span>
            <span>.</span>
            <span>.</span>
          </span>
        </span>
      )}
      {state.kind === 'error' && <span className="why-wrong-error">{state.message}</span>}
    </div>
  )
}