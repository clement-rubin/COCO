import { useState } from 'react'
import { useRouter } from 'next/router'
import { useAuth } from '../components/AuthContext'
import AuthShell, { AuthError, AuthField, AuthLink } from '../components/AuthShell'
import { handleAuthError } from '../utils/errorHandler'

// Seulement une page de l'app : jamais une adresse externe passée dans le lien
const safePath = (value) => (typeof value === 'string' && /^\/(?![/\\])/.test(value) ? value : '/')

export default function Login() {
  const router = useRouter()
  const { signIn } = useAuth()
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState(null)

  const submit = async (event) => {
    event.preventDefault()
    setLoading(true)
    setError(null)
    try {
      const { error: failure } = await signIn(email.trim(), password)
      if (failure) throw failure
      router.push(safePath(router.query.redirect))
    } catch (failure) {
      setError(handleAuthError(failure).userError)
      setLoading(false)
    }
  }

  return (
    <AuthShell title="Te revoilà" sub="Ton cercle a cuisiné pendant ton absence." footer={<>Pas encore de compte ? <AuthLink href="/signup">Créer un compte</AuthLink></>}>
      <AuthError error={error} email={email} />
      <form onSubmit={submit}>
        <AuthField id="email" label="Email" type="email" autoComplete="email" value={email} onChange={setEmail} />
        <AuthField id="password" label="Mot de passe" type="password" autoComplete="current-password" value={password} onChange={setPassword} />
        <button type="submit" className="c-btn c-btn--lg c-btn--block" style={{ marginTop: 22 }} disabled={loading}>{loading ? 'Connexion…' : 'Se connecter'}</button>
      </form>
      <p style={{ marginTop: 10, textAlign: 'center' }}><AuthLink href="/forgot-password">Mot de passe oublié ?</AuthLink></p>
    </AuthShell>
  )
}
