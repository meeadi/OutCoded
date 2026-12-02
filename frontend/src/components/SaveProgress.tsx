import { useState, type FormEvent } from 'react'
import { setFinishingSignup } from '../lib/guest'
import { supabase } from '../lib/supabase'

type Props = {
  reason: 'ranked' | null // why they're here: tried ranked, or chose to save
  step: 'email' | 'password' // password: the email is confirmed, finish up
  onDone: () => void // saved: back to playing, now with a full account
  onBack: () => void
}

// A guest becomes a full account: same player, same name, same stats.
// Step 1 adds an email (confirmed by a link), step 2 sets a password.
export default function SaveProgress({ reason, step: firstStep, onDone, onBack }: Props) {
  const [step, setStep] = useState<'email' | 'sent' | 'password' | 'done'>(firstStep)
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [again, setAgain] = useState('')
  const [message, setMessage] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  async function sendEmail(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setBusy(true)
    setMessage(null)
    const { data, error } = await supabase.auth.updateUser(
      { email },
      { emailRedirectTo: window.location.origin },
    )
    setBusy(false)
    if (error) {
      setMessage(error.message)
      return
    }
    setFinishingSignup(true)
    if (data.user && !data.user.is_anonymous) {
      // Email confirmation is off (the dev project): the email counts straight away.
      await supabase.auth.refreshSession() // a token that no longer says "guest"
      setStep('password')
    } else setStep('sent')
  }

  async function savePassword(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (password !== again) {
      setMessage("those passwords don't match.")
      return
    }
    setBusy(true)
    setMessage(null)
    const { error } = await supabase.auth.updateUser({ password })
    if (!error) await supabase.auth.refreshSession() // a fresh token that no longer says "guest"
    setBusy(false)
    if (error) {
      setMessage(error.message)
      return
    }
    setFinishingSignup(false)
    setStep('done')
  }

  if (step === 'done') {
    return (
      <div className="auth">
        <h2 className="auth-title">you're official</h2>
        <p className="auth-note">same name, same stats, and ranked is open. go get rated.</p>
        <button className="btn-primary" onClick={onDone} autoFocus>
          let's go
        </button>
      </div>
    )
  }

  if (step === 'sent') {
    return (
      <div className="auth">
        <h2 className="auth-title">check your inbox</h2>
        <p className="auth-note">
          we sent a link to <strong>{email}</strong>. open it on this device to finish. check spam
          too.
        </p>
        <button className="link" onClick={() => setStep('email')}>
          wrong email? try again
        </button>
        <button className="link" onClick={onBack}>
          ← keep playing as a guest
        </button>
      </div>
    )
  }

  if (step === 'password') {
    return (
      <form className="auth" onSubmit={savePassword}>
        <h2 className="auth-title">last step: a password</h2>
        <p className="auth-note">so you can sign in from anywhere.</p>
        <input
          type="password"
          placeholder="password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          autoComplete="new-password"
          minLength={6}
          required
          autoFocus
        />
        <input
          type="password"
          placeholder="password, again"
          value={again}
          onChange={(e) => setAgain(e.target.value)}
          autoComplete="new-password"
          minLength={6}
          required
        />
        <button className="btn-primary" type="submit" disabled={busy}>
          {busy ? '...' : 'save my account'}
        </button>
        {message && <p className="auth-message">{message}</p>}
      </form>
    )
  }

  return (
    <form className="auth" onSubmit={sendEmail}>
      <h2 className="auth-title">
        {reason === 'ranked' ? 'ranked needs an account' : 'save your progress'}
      </h2>
      <p className="auth-note">
        {reason === 'ranked'
          ? "ratings only mean something when accounts are real. sign up and everything you've played as a guest comes with you."
          : 'right now your progress lives in this browser. add an email and it comes with you: same name, same stats.'}
      </p>
      <input
        type="email"
        placeholder="email"
        value={email}
        onChange={(e) => setEmail(e.target.value)}
        autoComplete="email"
        required
        autoFocus
      />
      <button className="btn-primary" type="submit" disabled={busy}>
        {busy ? '...' : 'continue'}
      </button>
      {message && <p className="auth-message">{message}</p>}
      <button type="button" className="link" onClick={onBack}>
        ← not now
      </button>
    </form>
  )
}