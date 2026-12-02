// Guests play without an account. Turning one into a full account takes two
// steps (confirm an email, then set a password), possibly with a trip to the
// inbox in between. This flag remembers we're halfway, so coming back from the
// email link lands on "choose a password".
const FINISHING_KEY = 'finishing-signup'

export function finishingSignup(): boolean {
  try {
    return localStorage.getItem(FINISHING_KEY) === 'yes'
  } catch {
    return false
  }
}

export function setFinishingSignup(on: boolean): void {
  try {
    if (on) localStorage.setItem(FINISHING_KEY, 'yes')
    else localStorage.removeItem(FINISHING_KEY)
  } catch {
    // storage blocked: the password step just won't reopen by itself
  }
}