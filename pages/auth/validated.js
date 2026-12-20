import { useEffect } from 'react'
import Link from 'next/link'
import { useAuth } from '../../components/AuthContext'
import AuthShell from '../../components/AuthShell'
import { Icon } from '../../components/ui'
import { logUserInteraction } from '../../utils/logger'

export default function AccountValidated() {
  const { user } = useAuth()
  const name = user?.user_metadata?.display_name

  useEffect(() => { logUserInteraction('ACCOUNT_VALIDATED_VIEW', 'auth-validated', {}) }, [])

  return (
    <AuthShell title={name ? `Bienvenue, ${name}` : 'Email confirmé'} sub="Ton compte est prêt.">
      {user ? (
        <>
          <Link href="/share-photo" className="c-btn c-btn--lg c-btn--block"><Icon name="camera" size={20} />Publier mon premier plat</Link>
          <div className="c-menu" style={{ marginTop: 14 }}>
            <Link href="/amis?tab=decouvrir"><Icon name="users" />Trouver mes amis<Icon name="next" /></Link>
            <Link href="/profil"><Icon name="user" />Compléter mon profil<Icon name="next" /></Link>
            <Link href="/explorer"><Icon name="compass" />Explorer les plats<Icon name="next" /></Link>
          </div>
        </>
      ) : (
        <>
          <p className="c-text">Il ne te reste plus qu’à te connecter.</p>
          <Link href="/login" className="c-btn c-btn--lg c-btn--block" style={{ marginTop: 20 }}>Se connecter</Link>
        </>
      )}
    </AuthShell>
  )
}
