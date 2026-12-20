import { useEffect, useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/router'
import AuthShell, { AuthError, AuthField } from '../../components/AuthShell'
import { Loading } from '../../components/ui'
import { supabase } from '../../lib/supabase'
import { handleAuthError } from '../../utils/errorHandler'

export default function ResetPassword() {
  const router = useRouter()
  const [password, setPassword] = useState('')
  const [confirm, setConfirm] = useState('')
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState(null)
  const [state, setState] = useState('checking')

  // Le lien de l'email ouvre une session ; sans elle, on redemande un lien
  useEffect(() => {
    supabase.auth.getSession().then(({ data: { session } }) => {
      if (session) setState('ready')
      else router.replace('/forgot-password')
    })
  }, [router])

  const submit = async (event) => {
    event.preventDefault()
    if (password.length < 6) { setError({ message: 'Le mot de passe doit faire au moins 6 caractères.' }); return }
    if (password !== confirm) { setError({ message: 'Les deux mots de passe sont différents.' }); return }
    setLoading(true)
    setError(null)
    try {
      const { error: failure } = await supabase.auth.updateUser({ password })
      if (failure) throw failure
      setState('done')
    } catch (failure) {
      setError(handleAuthError(failure).userError)
    } finally {
      setLoading(false)
    }
  }

  if (state === 'done') {
    return (
      <AuthShell title="C’est changé" sub="Ton nouveau mot de passe est actif.">
        <p className="c-text">Utilise-le à ta prochaine connexion.</p>
        <Link href="/" className="c-btn c-btn--lg c-btn--block" style={{ marginTop: 20 }}>Aller à l’accueil</Link>
      </AuthShell>
    )
  }

  return (
    <AuthShell title="Nouveau mot de passe" sub="Choisis-en un que tu n’utilises pas ailleurs.">
      {state === 'checking' ? <Loading label="On vérifie ton lien" /> : (
        <>
          <AuthError error={error} />
          <form onSubmit={submit} noValidate>
            <AuthField id="password" label="Nouveau mot de passe" hint="6 caractères au minimum." type="password" autoComplete="new-password" value={password} onChange={setPassword} />
            <AuthField id="confirm" label="Le même, encore une fois" type="password" autoComplete="new-password" value={confirm} onChange={setConfirm} />
            <button type="submit" className="c-btn c-btn--lg c-btn--block" style={{ marginTop: 22 }} disabled={loading}>{loading ? 'Enregistrement…' : 'Enregistrer'}</button>
          </form>
        </>
      )}
    </AuthShell>
  )
}
