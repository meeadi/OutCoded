import type { PracticeSettings, Preset } from './practice'
import { supabase } from './supabase'

const API_URL = import.meta.env.VITE_API_URL ?? 'http://localhost:8000'

export type Question = {
  format: string
  category: string
  language: string | null
  difficulty: string
  prompt: string
  code: string | null
  options: string[]
  time_limit_s: number
  rating: number
  rating_deviation: number
}

export type NextQuestion = {
  attempt_id: string
  question: Question
  widened: boolean // the chosen difficulty ran dry, so this one comes from outside it
}

export type PracticeTopic = {
  id: string
  name: string
  counts: Record<Preset | 'all', number> // questions per difficulty preset
  mistakes: number // questions you last got wrong (for review)
}

export type PracticeTopics = {
  rating: number
  topics: PracticeTopic[]
}

export type AnswerResult = {
  correct: boolean
  timed_out: boolean
  correct_choice: number
  response_ms: number
  explanation: string
}

export type MistakeExplanation = {
  text: string
  remaining: number // explanations left today
}

export type Profile = {
  id: string
  username: string | null
  rating: number
  rating_deviation: number
  created_at: string
  guest: boolean // signed in anonymously: everything but ranked
}

export type WinLossRecord = { games: number; wins: number; losses: number; draws: number }

export type LeaderboardRow = {
  rank: number
  username: string
  rating: number
  rating_deviation: number
  record: WinLossRecord
}

export type Leaderboard = {
  placement_matches: number
  players: LeaderboardRow[]
  you: LeaderboardRow | null
  your_games: number
}

export type TopicStat = {
  id: string
  name: string
  answered: number
  correct: number
  solved: number // different questions answered right at least once
  total: number // questions in the topic
  skill: number | null // performance rating in this topic; null until 5 answers
}

export type PlayerProfile = {
  username: string
  rating: number
  rating_deviation: number
  joined: string
  rank: number | null
  placement_matches: number
  record: WinLossRecord
  history: { at: string; rating: number }[]
  recent: {
    at: string
    opponent: string | null
    result: 'win' | 'loss' | 'draw'
    change: number
    score_you: number
    score_opponent: number
    forfeit: boolean
  }[]
  topics: TopicStat[] // every topic, practice and matches together
  guest: boolean // signed in anonymously (no ranked until they sign up)
  strongest: string | null // topic ids; null until two topics have a skill
  weakest: string | null
}

// An error from our backend, carrying its HTTP status and readable message.
export class ApiError extends Error {
  status: number

  constructor(status: number, message: string) {
    super(message)
    this.status = status
  }
}

export type MatchInfo = {
  code: string
  status: 'waiting' | 'playing' | 'finished' | 'abandoned'
  host: string | null
}

export type RoomInfo = {
  code: string
  host: string
  status: 'lobby' | 'playing' | 'finished' | 'abandoned'
  players: number
  max_players: number
}

// Every request carries the player's sign-in token so the backend knows who they are.
async function request<T>(method: 'GET' | 'POST' | 'PUT', path: string, body?: unknown): Promise<T> {
  const { data } = await supabase.auth.getSession()
  const token = data.session?.access_token

  const response = await fetch(`${API_URL}${path}`, {
    method,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  })

  if (!response.ok) {
    let message = `Something went wrong (${response.status})`
    try {
      const error = await response.json()
      if (typeof error.detail === 'string') message = error.detail
    } catch {
      // response wasn't JSON; keep the generic message
    }
    throw new ApiError(response.status, message)
  }
  return response.json() as Promise<T>
}

// Ping the backend so it starts waking up early (free hosting sleeps when idle).
export function wakeServer(): void {
  fetch(`${API_URL}/health`).catch(() => {})
}

// WebSocket address for a path on the same backend (http -> ws, https -> wss).
export function wsUrl(path: string): string {
  return API_URL.replace(/^http/, 'ws') + path
}

export const api = {
  me: () => request<Profile>('GET', '/me'),
  setUsername: (username: string) => request<Profile>('PUT', '/me/username', { username }),
  practiceTopics: () => request<PracticeTopics>('GET', '/solo/topics'),
  nextQuestion: (settings: PracticeSettings) =>
    request<NextQuestion>('POST', '/solo/next', {
      topics: settings.topics,
      preset: settings.preset,
      variant: settings.variant,
    }),
  submitAnswer: (attemptId: string, choice: number | null, awayMs: number) =>
    request<AnswerResult>('POST', '/solo/answer', { attempt_id: attemptId, choice, away_ms: awayMs }),
  explainMistake: (attemptId: string) =>
    request<MistakeExplanation>('POST', '/solo/explain', { attempt_id: attemptId }),
  createMatch: () => request<{code: string} > ('POST', '/matches'),
  leaderboard: () => request<Leaderboard>('GET', '/leaderboard'),
  createRoom: () => request<{ code: string }>('POST', '/rooms'),
  roomInfo: (code: string) => request<RoomInfo>('GET', `/rooms/${encodeURIComponent(code)}`),
  matchInfo: (code: string) => request<MatchInfo>('GET', `/matches/${encodeURIComponent(code)}`),
  player: (username: string) =>
    request<PlayerProfile>('GET', `/players/${encodeURIComponent(username)}`),
}