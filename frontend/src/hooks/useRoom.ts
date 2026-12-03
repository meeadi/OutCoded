import { useCallback, useEffect, useReducer, useRef, useState } from 'react'
import { wsUrl } from '../lib/api'
import { initialRoomState, roomReducer, type ServerMessage } from '../lib/room'
import { supabase } from '../lib/supabase'

const SILENCE_MS = 25_000 // the server pings every 10 s; this long without a word means the line is dead

// One live connection to a room, for the host and for players. If the line
// drops, it keeps trying to get back in: the room doesn't wait, but your
// score and place stay yours.
export function useRoom(code: string) {
  const [state, dispatch] = useReducer(roomReducer, initialRoomState)
  const [reconnecting, setReconnecting] = useState(false)
  const socket = useRef<WebSocket | null>(null)

  useEffect(() => {
    let done = false // the room is over for us, or we left the screen: stop reconnecting
    let ws: WebSocket | null = null
    let tries = 0
    let retry: ReturnType<typeof setTimeout> | undefined
    let watchdog: ReturnType<typeof setTimeout> | undefined

    function connect() {
      const current = new WebSocket(wsUrl(`/ws/rooms/${code}`))
      ws = current
      socket.current = current

      const listen = () => {
        clearTimeout(watchdog)
        watchdog = setTimeout(() => current.close(), SILENCE_MS)
      }

      current.onopen = async () => {
        listen()
        const { data } = await supabase.auth.getSession()
        current.send(JSON.stringify({ type: 'auth', token: data.session?.access_token ?? '' }))
      }

      current.onmessage = (event) => {
        listen()
        tries = 0
        setReconnecting(false)
        const message = JSON.parse(event.data) as ServerMessage
        dispatch({ type: 'message', message, now: Date.now() })
        if (message.type === 'kicked' || message.type === 'error' || message.type === 'game_over') {
          // Nothing more will come: stop listening (and don't mistake the quiet for a dropped line).
          done = true
          clearTimeout(watchdog)
          current.close()
        }
      }

      current.onclose = (event) => {
        clearTimeout(watchdog)
        if (done || current !== ws) return
        if (event.code === 4000) {
          done = true
          dispatch({ type: 'closed', message: 'this room is open in another tab now.' })
          return
        }
        if (event.code === 4003 || event.code === 4004) {
          done = true // refused for good: the reason already came as an error message
          return
        }
        setReconnecting(true)
        retry = setTimeout(connect, Math.min(5000, 500 * 2 ** tries++))
      }
    }

    connect()
    return () => {
      done = true
      clearTimeout(retry)
      clearTimeout(watchdog)
      ws?.close()
    }
  }, [code])

  const send = useCallback((message: object) => {
    if (socket.current?.readyState === WebSocket.OPEN) socket.current.send(JSON.stringify(message))
  }, [])

  const answer = useCallback(
    (choice: number | null, awayMs: number) => {
      dispatch({ type: 'picked', choice })
      send({ type: 'answer', choice, away_ms: awayMs })
    },
    [send],
  )

  // Leaving on purpose (players): drop out of the lobby, or the game, right away.
  const leave = useCallback(() => send({ type: 'leave' }), [send])

  // Team battle: pick a side in the lobby.
  const chooseTeam = useCallback((team: 0 | 1) => send({ type: 'team', team }), [send])

  return { state, reconnecting, send, answer, leave, chooseTeam }
}