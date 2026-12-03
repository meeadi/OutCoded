import { useRoom } from '../hooks/useRoom'
import Loader from './Loader'
import RoomHost from './RoomHost'
import RoomPlayer from './RoomPlayer'

type Props = {
  code: string
  effects: boolean
  onExit: () => void
  onHostAnother: () => void
}

// A room: the host's big screen or a player's phone, depending on who you are.
export default function Room({ code, effects, onExit, onHostAnother }: Props) {
  const { state, reconnecting, send, answer, leave, chooseTeam } = useRoom(code)

  if (state.phase === 'closed') {
    return (
      <div className="codeoff-center">
        <p className="auth-message">{state.closedMessage || 'this room has closed.'}</p>
        <button className="link" onClick={onExit}>
          ← back to menu
        </button>
      </div>
    )
  }
  if (state.phase === 'connecting' || !state.role) return <Loader label="joining the room" />

  return (
    <>
      {reconnecting && (
        <p className="opp-away" role="status">
          connection lost · reconnecting...
        </p>
      )}
      {state.role === 'host' ? (
        <RoomHost
          code={code}
          state={state}
          send={send}
          onExit={onExit}
          onHostAnother={onHostAnother}
        />
      ) : (
        <RoomPlayer
          code={code}
          state={state}
          effects={effects}
          answer={answer}
          onTeam={chooseTeam}
          onLeave={() => {
            leave()
            onExit()
          }}
          onExit={onExit}
        />
      )}
    </>
  )
}