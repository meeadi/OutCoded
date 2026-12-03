// Rooms: what the server sends (see backend/app/room.py), and how the screen's
// state follows from it. Pure functions only, so the screens stay simple.

import type { Question } from './api'

export type Difficulty = 'easy' | 'medium' | 'hard' | 'any'

export type RoomSettings = {
  mode: 'ffa' | 'teams'
  topics: string[] // empty = every topic
  difficulty: Difficulty
  rounds: number
  available: number // questions that match these settings
}

export type Standing = {
  username: string
  score: number
  place: number
  last_points: number | null // points from the latest round; null = sat it out
  connected: boolean
  team: 0 | 1 | null // team battle: 0 tabs, 1 spaces
}

// Team battle: a team's score is its members' average.
export type TeamScore = {
  team: 0 | 1
  name: string // "tabs" or "spaces"
  members: number
  total: number
  score: number // average per member
  place: 1 | 2 // equal averages both get 1
}

export type RoundMessage = {
  type: 'round'
  round: number
  of: number
  question: Question
  time_left_ms: number
}

export type RevealMessage = {
  type: 'reveal'
  round: number
  of: number
  explanation: string
  standings: Standing[]
  teams: TeamScore[] | null
  next_in: number
  correct_choice: number | null // on your screen (players) or in the original order (host)
  // players only
  you?: { correct: boolean; timed_out: boolean; response_ms: number; points: number } | null
  score?: number
  place?: number
  // host only
  picks?: number[] // how many picked each option
  answered?: number
  total?: number
}

export type OverMessage = {
  type: 'game_over'
  standings: Standing[]
  teams: TeamScore[] | null
  rounds_played: number
  of: number
  ended_early: boolean
  note: string | null
}

export type ServerMessage =
  | {
      type: 'room'
      role: 'host' | 'player'
      you: string
      code: string
      host: string
      status: 'lobby' | 'playing' | 'finished' | 'abandoned'
      settings: RoomSettings
      players: Standing[]
      teams: TeamScore[] | null
      max_players: number
      round: { number: number; of: number } | null
    }
  | { type: 'players'; players: Standing[]; teams: TeamScore[] | null }
  | { type: 'settings'; settings: RoomSettings }
  | { type: 'starting'; in: number }
  | RoundMessage
  | { type: 'locked' }
  | { type: 'progress'; answered: number; total: number }
  | RevealMessage
  | OverMessage
  | { type: 'kicked'; message: string }
  | { type: 'notice'; message: string }
  | { type: 'error'; message: string }
  | { type: 'ping' }

export type Phase =
  | 'connecting'
  | 'lobby'
  | 'starting' // countdown before the first question
  | 'between' // in a game, waiting for the next question (e.g. joined mid-game)
  | 'question'
  | 'reveal'
  | 'over'
  | 'closed' // kicked, room gone, or an error: nothing more will happen

export type RoomState = {
  phase: Phase
  role: 'host' | 'player' | null
  you: string
  host: string
  settings: RoomSettings | null
  players: Standing[]
  teams: TeamScore[] | null // team battle only
  maxPlayers: number
  round: RoundMessage | null
  elapsedMs: number // how much of the question's time was already gone when it arrived
  picked: number | null // what this player chose
  locked: boolean
  progress: { answered: number; total: number }
  reveal: RevealMessage | null
  revealedAt: number // Date.now() when the results arrived
  over: OverMessage | null
  startsAt: number // Date.now() when the game starts (countdown)
  notice: string | null
  closedMessage: string
}

export const initialRoomState: RoomState = {
  phase: 'connecting',
  role: null,
  you: '',
  host: '',
  settings: null,
  players: [],
  teams: null,
  maxPlayers: 50,
  round: null,
  elapsedMs: 0,
  picked: null,
  locked: false,
  progress: { answered: 0, total: 0 },
  reveal: null,
  revealedAt: 0,
  over: null,
  startsAt: 0,
  notice: null,
  closedMessage: '',
}

export type RoomAction =
  | { type: 'message'; message: ServerMessage; now: number }
  | { type: 'picked'; choice: number | null }
  | { type: 'closed'; message: string }

export function roomReducer(state: RoomState, action: RoomAction): RoomState {
  if (action.type === 'picked') return { ...state, picked: action.choice, locked: true }
  if (action.type === 'closed') return { ...state, phase: 'closed', closedMessage: action.message }

  const { message, now } = action
  switch (message.type) {
    case 'room': {
      // Back after a dropped connection, still on the same question or its results: stay there.
      const stillHere =
        message.status === 'playing' &&
        message.round?.number === state.round?.round &&
        (state.phase === 'question' || state.phase === 'reveal')
      return {
        ...state,
        phase: stillHere
          ? state.phase
          : message.status === 'lobby'
            ? 'lobby'
            : message.status === 'playing'
              ? 'between'
              : 'closed',
        role: message.role,
        you: message.you,
        host: message.host,
        settings: message.settings,
        players: message.players,
        teams: message.teams,
        maxPlayers: message.max_players,
        notice: null,
      }
    }
    case 'players':
      return { ...state, players: message.players, teams: message.teams }
    case 'settings':
      return { ...state, settings: message.settings }
    case 'starting':
      return { ...state, phase: 'starting', startsAt: now + message.in * 1000 }
    case 'round': {
      const sameQuestion = state.round?.round === message.round && state.phase === 'question'
      const gone = message.question.time_limit_s * 1000 - message.time_left_ms
      return {
        ...state,
        phase: 'question',
        round: message,
        elapsedMs: sameQuestion ? state.elapsedMs : Math.max(0, gone),
        // Coming back to the same question keeps what was already picked.
        picked: sameQuestion ? state.picked : null,
        locked: sameQuestion ? state.locked : false,
        reveal: null,
      }
    }
    case 'locked':
      return { ...state, locked: true }
    case 'progress':
      return { ...state, progress: { answered: message.answered, total: message.total } }
    case 'reveal':
      return {
        ...state,
        phase: 'reveal',
        reveal: message,
        revealedAt: now,
        players: message.standings,
        teams: message.teams,
      }
    case 'game_over':
      return {
        ...state,
        phase: 'over',
        over: message,
        players: message.standings,
        teams: message.teams,
      }
    case 'kicked':
      return { ...state, phase: 'closed', closedMessage: message.message }
    case 'notice':
      return { ...state, notice: message.message }
    case 'error':
      return { ...state, phase: 'closed', closedMessage: message.message }
    case 'ping':
      return state
  }
}

// "tabs win!" or "it's a draw!", for the end of a team battle.
export function teamResult(teams: TeamScore[]): string {
  const winners = teams.filter((t) => t.place === 1)
  return winners.length === 2 ? "it's a draw!" : `${winners[0].name} win!`
}

export function secondsUntil(time: number, now: number): number {
  return Math.max(0, Math.ceil((time - now) / 1000))
}

export function roomLink(code: string): string {
  return `${window.location.origin}${window.location.pathname}?room=${code}`
}

// "4th", "21st"...
export function ordinal(n: number): string {
  const tens = n % 100
  if (tens >= 11 && tens <= 13) return `${n}th`
  return `${n}${['th', 'st', 'nd', 'rd'][n % 10] ?? 'th'}`
}