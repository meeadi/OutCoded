import { THEMES } from './themes'

// The first-visit welcome and the spotlight tour: whether you've seen them, and the stops.

const KEY = 'tour'

export function tourSeen(): boolean {
  try {
    return localStorage.getItem(KEY) === 'done'
  } catch {
    return true // no storage (private mode): don't nag on every visit
  }
}

export function markTourSeen() {
  try {
    localStorage.setItem(KEY, 'done')
  } catch {
    // no storage: the tour shows again next time, which is fine
  }
}

export type TourStep = {
  target: string // a CSS selector for the thing to spotlight
  title: string
  text: string
}

// The stops, in order: the four menu cards, then the header.
export function tourSteps(guest: boolean): TourStep[] {
  return [
    {
      target: '.menu > .mode:nth-child(1)',
      title: 'practice',
      text: 'warm up here. pick topics and a mode: rush, blitz, survival, zen. nothing here touches your rating.',
    },
    guest
      ? {
          target: '.menu > .mode:nth-child(2)',
          title: 'ranked 🔒',
          text: 'locked for guests. save your progress (just an email) and your rating starts here.',
        }
      : {
          target: '.menu > .mode:nth-child(2)',
          title: 'ranked code-off',
          text: 'get matched with someone your level. win and your rating climbs. lose and... well.',
        },
    {
      target: '.menu > .mode:nth-child(3)',
      title: 'code-off',
      text: 'challenge a friend with a link or a QR code, or host a whole room for your club.',
    },
    {
      target: '.menu > .mode:nth-child(4)',
      title: 'leaderboard',
      text: "who's actually cracked. your name could be up there.",
    },
    {
      target: '.logo-button',
      title: 'the logo is a menu',
      text: 'hover or tap it to jump anywhere, from anywhere.',
    },
    {
      target: '.theme-picker',
      title: 'make it yours',
      text: `${THEMES.length} themes. some calm, some... a lot. try neon.`,
    },
    {
      target: '.fx-toggle',
      title: 'fx',
      text: "screen shake, flashes and confetti. turn it off if you're playing in a lecture.",
    },
    {
      target: '.help-button',
      title: 'lost?',
      text: 'this ? brings the tour back and explains the rules. now go outcode someone.',
    },
  ]
}