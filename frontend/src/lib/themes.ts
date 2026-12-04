// Every theme the player can pick. The look itself lives in index.css under
// [data-theme="<id>"]; this list is for the picker (names, vibes, previews).
export const THEMES = [
  {
    id: 'midnight',
    name: 'midnight',
    vibe: 'the original. calm and dark.',
    swatch: { bg: '#14151a', text: '#e6e6e6', accent: '#7c5cff' },
  },
  {
    id: 'paper',
    name: 'paper',
    vibe: 'light, warm, easy on the eyes.',
    swatch: { bg: '#f4f1ea', text: '#2b2a27', accent: '#d9480f' },
  },
  {
    id: 'matcha',
    name: 'matcha',
    vibe: 'earthy greens.',
    swatch: { bg: '#1d2420', text: '#dfe8d8', accent: '#a3c76d' },
  },
  {
    id: 'neon',
    name: 'neon',
    vibe: 'synthwave glow and a grid horizon.',
    swatch: { bg: 'linear-gradient(180deg, #0d0221, #2a0a4a)', text: '#f3e8ff', accent: '#ff2fd0' },
  },
  {
    id: 'terminal',
    name: 'terminal',
    vibe: 'green phosphor CRT, scanlines and all.',
    swatch: { bg: '#030a04', text: '#4dff88', accent: '#c6ff3d' },
  },
  {
    id: 'sunset',
    name: 'sunset',
    vibe: 'golden hour behind the mountains.',
    swatch: { bg: 'linear-gradient(160deg, #2b1a3d, #7a3b4a)', text: '#ffeede', accent: '#ffb36b' },
  },
    {
    id: 'aurora',
    name: 'aurora',
    vibe: 'northern lights over a starry night.',
    swatch: { bg: 'linear-gradient(180deg, #0b1a2e, #070b1a)', text: '#e6f0ff', accent: '#5cf2b0' },
  },
  {
    id: 'lofi',
    name: 'lofi rain',
    vibe: 'rain on the window, lamp on, beats on.',
    swatch: { bg: 'linear-gradient(180deg, #1d2232, #171b25)', text: '#e8e2d6', accent: '#f2b16b' },
  },
  {
    id: 'sakura',
    name: 'sakura',
    vibe: 'cherry blossoms drifting by.',
    swatch: { bg: '#fbf3ee', text: '#3b2a2f', accent: '#e0567f' },
  },
  {
    id: 'deepsea',
    name: 'deep sea',
    vibe: 'bubbles, light beams, total calm.',
    swatch: { bg: 'linear-gradient(180deg, #06324a, #031827)', text: '#dff6ff', accent: '#3ee6d8' },
  },
  // These five react to the game: right answers, misses and streaks (see effects.ts).
  {
    id: 'inferno',
    name: 'inferno',
    vibe: 'embers rise. every streak stokes the fire.',
    swatch: { bg: 'linear-gradient(180deg, #1a0605, #4a1206)', text: '#ffe2c8', accent: '#ff6a1a' },
  },
  {
    id: 'arcade',
    name: 'arcade',
    vibe: 'insert coin. combos, misses, pixels.',
    swatch: { bg: '#0b0b2e', text: '#f4f4ff', accent: '#ffd23f' },
  },
  {
    id: 'cyberpunk',
    name: 'cyberpunk',
    vibe: 'neon signs, glitches, chrome.',
    swatch: { bg: '#07070c', text: '#e9fbff', accent: '#fcee0a' },
  },
  {
    id: 'hyperspace',
    name: 'hyperspace',
    vibe: 'get it right and jump to lightspeed.',
    swatch: { bg: 'radial-gradient(circle, #1b1e4a, #04040f)', text: '#e8ecff', accent: '#8ab4ff' },
  },
  {
    id: 'velvet',
    name: 'velvet',
    vibe: 'deep wine, gold, slow silk light.',
    swatch: { bg: 'linear-gradient(135deg, #3a0d1e, #1c0610)', text: '#f6e7d4', accent: '#d9b25f' },
  },
  {
    id: 'storm',
    name: 'thunderstorm',
    vibe: 'misses crack lightning. a streak clears the sky.',
    swatch: { bg: 'linear-gradient(180deg, #2a3442, #0e1218)', text: '#dfe6ee', accent: '#7fc8ff' },
  },
  {
    id: 'abyss',
    name: 'abyss',
    vibe: 'glowing jellyfish wake up as you get it right.',
    swatch: { bg: 'radial-gradient(circle, #06233a, #01040a)', text: '#d6f7ff', accent: '#4ef0ff' },
  },
  {
    id: 'chalkboard',
    name: 'chalkboard',
    vibe: 'ticks, crosses and chalk dust.',
    swatch: { bg: '#24382c', text: '#eef1ea', accent: '#f7e48c' },
  },
  {
    id: 'blueprint',
    name: 'blueprint',
    vibe: 'right answers get drafted. streaks build machines.',
    swatch: { bg: '#0d3b6e', text: '#e8f1ff', accent: '#ffffff' },
  },
  {
    id: 'comic',
    name: 'comic',
    vibe: 'POW! ZAP! KA-BOOM! (and the odd "oof.")',
    swatch: { bg: '#fff4d6', text: '#161616', accent: '#2563eb' },
  },
  {
    id: 'zen',
    name: 'zen garden',
    vibe: 'raked sand. every right answer, a ripple.',
    swatch: { bg: '#ece3d0', text: '#3b342b', accent: '#5f7f45' },
  },
  {
    id: 'origami',
    name: 'origami',
    vibe: 'paper cranes take flight when you nail it.',
    swatch: { bg: '#f6f0e7', text: '#3d3a45', accent: '#e07a5f' },
  },
  {
    id: 'sunrise',
    name: 'sunrise',
    vibe: 'keep a streak going and the sun comes up.',
    swatch: { bg: 'linear-gradient(180deg, #d9c8f0, #ffd9b8)', text: '#3a2f4a', accent: '#ff7a59' },
  },
] as const

// The picker splits the list here: calm themes above, the ones that react to the game below.
export const FIRST_REACTIVE = 'inferno'

export type ThemeId = (typeof THEMES)[number]['id']

export function isThemeId(value: string | null): value is ThemeId {
  return THEMES.some((t) => t.id === value)
}

// Paint the page with a theme (the picker uses this to preview on hover).
export function paintTheme(id: ThemeId): void {
  document.documentElement.dataset.theme = id
}