import { useState } from 'react'
import Link from 'next/link'
import { useAuth } from '../components/AuthContext'
import AuthShell, { AuthError, AuthField, AuthLink } from '../components/AuthShell'
import { handleAuthError } from '../utils/errorHandler'

export default function ForgotPassword() {
  const { resetPassword } = useAuth()
  const [email, setEmail] = useState('')
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState(null)
  const [sent, setSent] = useState(false)

  const submit = async (event) => {
    event.preventDefault()
    setLoading(true)
    setError(null)
    try {
      const { error: failure } = await resetPassword(email.trim())
      if (failure) throw failure
      setSent(true)
    } catch (failure) {
      setError(handleAuthError(failure).userError)
    } finally {
      setLoading(false)
    }
  }

  if (sent) {
    return (
      <AuthShell title="Regarde tes emails" sub="Le lien est en route.">
        <p className="c-text">Un lien pour choisir un nouveau mot de passe est parti à <b>{email.trim()}</b>.</p>
        <p className="c-note" style={{ marginTop: 14 }}>Rien reçu ? Regarde dans les indésirables.</p>
        <Link href="/login" className="c-btn c-btn--lg c-btn--block" style={{ marginTop: 20 }}>Revenir à la connexion</Link>
      </AuthShell>
    )
  }

  return (
    <AuthShell title="Mot de passe oublié" sub="On t’envoie un lien pour en choisir un autre." footer={<AuthLink href="/login">Revenir à la connexion</AuthLink>}>
      <AuthError error={error} />
      <form onSubmit={submit}>
        <AuthField id="email" label="Email de ton compte" type="email" autoComplete="email" value={email} onChange={setEmail} />
        <button type="submit" className="c-btn c-btn--lg c-btn--block" style={{ marginTop: 22 }} disabled={loading}>{loading ? 'Envoi…' : 'Recevoir le lien'}</button>
      </form>
    </AuthShell>
  )
}
