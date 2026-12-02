import type { Question } from '../lib/api'

const CALIBRATED_RD = 150

type Props = {
  question: Question
  roundKey: string // changes for every new question, which restarts the timer
  running: boolean // the timer drains while this is true
  timed?: boolean // false: no timer at all (zen practice, blitz has its own clock)
  elapsedMs?: number // time already gone when the card appears (rejoining mid-question)
  picked: number | null // position the player chose, if any
  correctChoice: number | null // set once the answer is revealed
  disabled: boolean
  onAnswer: (choice: number | null) => void // null = time ran out
}

// The timer, question and options. Shared by solo rush and Code-Off.
export default function QuestionCard({
  question,
  roundKey,
  running,
  timed = true,
  elapsedMs = 0,
  picked,
  correctChoice,
  disabled,
  onAnswer,
}: Props) {
  const playState = running ? 'running' : 'paused'
  const panicAt = Math.max(0, question.time_limit_s - 5)
  const gone = elapsedMs / 1000 // a negative delay starts an animation partway through
  const calibrated = question.rating_deviation <= CALIBRATED_RD

  function optionClass(index: number) {
    if (correctChoice !== null) {
      if (index === correctChoice) return 'option correct'
      if (index === picked) return 'option wrong'
      return 'option faded'
    }
    if (picked !== null) return index === picked ? 'option locked' : 'option faded'
    return 'option'
  }

  return (
    <>
      {/* The key restarts the animations for every new question.
          In the last 5 seconds the bar turns red and starts to glow. */}
      {timed && (    
      <div
        key={roundKey}
        className="timer"
        style={{ animationDelay: `${panicAt - gone}s`, animationPlayState: playState }}
      >
        <div
          className="timer-fill"
          style={{
            animationDuration: `${question.time_limit_s}s, 0.3s`,
            animationDelay: `${-gone}s, ${panicAt - gone}s`,
            animationPlayState: `${playState}, ${playState}`,
          }}
          onAnimationEnd={(e) => {
            if (e.animationName === 'drain') onAnswer(null)
          }}
        />
      </div>
      )}

      <p className="meta">
        {question.category} · {question.difficulty}
        {calibrated && (
          <span title="difficulty rating, calibrated from players' answers">
            {' '}
            · {Math.round(question.rating)}
          </span>
        )}
      </p>
      <h2 className="prompt">{question.prompt}</h2>
      {question.code && (
        <pre className="code">
          <code>{question.code}</code>
        </pre>
      )}

      <div className="options">
        {question.options.map((option, index) => (
          <button
            key={index}
            className={optionClass(index)}
            onClick={() => onAnswer(index)}
            disabled={disabled}
          >
            <span className="option-key">{index + 1}</span>
            {option}
          </button>
        ))}
      </div>
    </>
  )
}