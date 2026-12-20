import { useState } from 'react'
import Link from 'next/link'
import { useAuth } from '../components/AuthContext'
import AuthShell, { AuthError, AuthField, AuthLink } from '../components/AuthShell'
import { logError } from '../utils/logger'

const check = ({ name, email, password }) => {
  if (name.length < 2 || name.length > 30) return 'Ton nom doit faire entre 2 et 30 caractères.'
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return 'Cette adresse email n’est pas valide.'
  if (password.length < 6) return 'Le mot de passe doit faire au moins 6 caractères.'
  return null
}

const explain = (message = '') => {
  if (message.includes('already registered')) return 'Cette adresse a déjà un compte. Connecte-toi plutôt.'
  if (message.includes('Invalid email')) return 'Cette adresse email n’est pas valide.'
  if (message.includes('Password')) return 'Ce mot de passe est trop simple. Choisis-en un plus long.'
  return 'Le compte n’a pas pu être créé. Réessaie dans un instant.'
}

export default function Signup() {
  const { signUp } = useAuth()
  const [name, setName] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState(null)
  const [sent, setSent] = useState(false)

  const submit = async (event) => {
    event.preventDefault()
    const values = { name: name.trim(), email: email.trim(), password }
    const problem = check(values)
    if (problem) { setError({ message: problem }); return }
    setLoading(true)
    setError(null)
    try {
      const { error: failure } = await signUp(values.email, values.password, values.name)
      if (failure) throw failure
      setSent(true)
    } catch (failure) {
      logError('Inscription', failure)
      setError({ message: explain(failure?.message) })
    } finally {
      setLoading(false)
    }
  }

  if (sent) {
    return (
      <AuthShell title="Plus qu’une étape" sub="Ton compte est créé.">
        <p className="c-text">Un email de confirmation est parti à <b>{email.trim()}</b>. Ouvre-le et clique sur le lien pour activer ton compte.</p>
        <p className="c-note" style={{ marginTop: 14 }}>Rien reçu ? Regarde dans les indésirables.</p>
        <Link href="/login" className="c-btn c-btn--lg c-btn--block" style={{ marginTop: 20 }}>Se connecter</Link>
      </AuthShell>
    )
  }

  return (
    <AuthShell title="Rejoins la table" sub="Publie tes plats et cuisine de saison avec tes proches." footer={<>Déjà un compte ? <AuthLink href="/login">Se connecter</AuthLink></>}>
      <AuthError error={error} />
      <form onSubmit={submit} noValidate>
        <AuthField id="name" label="Ton nom" hint="C’est celui que tes amis verront." autoComplete="nickname" maxLength={30} value={name} onChange={setName} />
        <AuthField id="email" label="Email" type="email" autoComplete="email" value={email} onChange={setEmail} />
        <AuthField id="password" label="Mot de passe" hint="6 caractères au minimum." type="password" autoComplete="new-password" value={password} onChange={setPassword} />
        <button type="submit" className="c-btn c-btn--lg c-btn--block" style={{ marginTop: 22 }} disabled={loading}>{loading ? 'Création…' : 'Créer mon compte'}</button>
      </form>
    </AuthShell>
  )
}
