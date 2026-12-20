import { useEffect, useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/router'
import { useAuth } from '../../components/AuthContext'
import AuthShell from '../../components/AuthShell'
import { ErrorNote, Loading } from '../../components/ui'

export default function Confirm() {
  const router = useRouter()
  const { loading } = useAuth()
  const [failed, setFailed] = useState(false)

  // Supabase renvoie ici après le clic dans l'email, avec une erreur si le lien
  // a expiré (dans l'adresse ou après le #)
  useEffect(() => {
    if (loading) return
    const params = new URLSearchParams(window.location.search)
    const hash = new URLSearchParams(window.location.hash.slice(1))
    if (params.get('error') || hash.get('error')) setFailed(true)
    else router.replace('/auth/validated')
  }, [loading, router])

  return (
    <AuthShell title={failed ? 'Lien expiré' : 'Un instant'} sub={failed ? 'Ça arrive : il ne sert qu’une fois.' : 'On confirme ton email.'}>
      {failed ? (
        <>
          <ErrorNote>Ton email n’a pas pu être confirmé avec ce lien.</ErrorNote>
          <p className="c-text" style={{ marginTop: 14 }}>Connecte-toi : si ton compte attend encore, on te proposera de renvoyer l’email.</p>
          <Link href="/login" className="c-btn c-btn--lg c-btn--block" style={{ marginTop: 20 }}>Se connecter</Link>
        </>
      ) : <Loading label="Confirmation en cours" />}
    </AuthShell>
  )
}
