import { useEffect, useRef, useState } from 'react'
import { useAuth } from './AuthContext'
import usePush from '../hooks/usePush'
import { supabase } from '../lib/supabase'
import { DEFAULT_PREFS } from '../lib/notificationMessages.mjs'
import { logError } from '../utils/logger'

const OPTIONS = [
  { key: 'likes', label: 'Quelqu’un aime ton plat' },
  { key: 'comments', label: 'Quelqu’un commente ton plat' },
  { key: 'friends', label: 'Demandes d’ami et acceptations' },
  { key: 'friend_posts', label: 'Un ami publie un plat' }
]

const MESSAGES = {
  unsupported: 'Ce navigateur ne gère pas les notifications.',
  denied: 'Les notifications sont bloquées. Autorise COCO dans les réglages du navigateur.',
  'needs-install': 'Sur iPhone, ajoute d’abord COCO à l’écran d’accueil (bouton Partager, puis « Sur l’écran d’accueil »), puis rouvre l’app.'
}

export default function NotificationSettings() {
  const { user } = useAuth()
  const push = usePush()
  const [prefs, setPrefs] = useState(DEFAULT_PREFS)
  const prefsRef = useRef(DEFAULT_PREFS)
  const [failed, setFailed] = useState(false)

  useEffect(() => {
    if (!user?.id) return
    supabase.from('notification_prefs').select('*').eq('user_id', user.id).maybeSingle()
      .then(({ data }) => {
        if (!data) return
        const loaded = { ...DEFAULT_PREFS, ...data }
        prefsRef.current = loaded
        setPrefs(loaded)
      })
  }, [user?.id])

  const toggle = async (key) => {
    if (!user?.id) return
    // Valeur la plus récente (plusieurs bascules rapprochées), pas celle de la fermeture
    const current = prefsRef.current
    const next = { ...current, [key]: !current[key] }
    prefsRef.current = next
    setPrefs(next)
    setFailed(false)
    const { error } = await supabase.from('notification_prefs').upsert({
      user_id: user.id,
      likes: next.likes,
      comments: next.comments,
      friends: next.friends,
      friend_posts: next.friend_posts,
      updated_at: new Date().toISOString()
    }, { onConflict: 'user_id' })
    if (error) {
      logError('Notification prefs not saved', error)
      // On ne rétablit que ce réglage, pas les autres modifiés entre-temps
      const reverted = { ...prefsRef.current, [key]: current[key] }
      prefsRef.current = reverted
      setPrefs(reverted)
      setFailed(true)
    }
  }

  return (
    <div className="c-card c-pad" style={{ marginTop: 12 }}>
      {push.state === 'off' && (
        <button type="button" className="c-btn c-btn--block" onClick={push.enable} disabled={push.busy}>
          {push.busy ? 'Un instant…' : 'Activer les notifications'}
        </button>
      )}
      {push.state === 'on' && (
        <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
          <span style={{ flex: 1 }}>Notifications activées sur cet appareil.</span>
          <button type="button" className="c-btn c-btn--tint c-btn--sm" onClick={push.disable} disabled={push.busy}>Désactiver</button>
        </div>
      )}
      {MESSAGES[push.state] && <p className="c-note">{MESSAGES[push.state]}</p>}
      {push.error && <p className="c-field__error" role="alert">{push.error}</p>}

      <div role="group" aria-label="Ce que tu reçois" style={{ marginTop: push.state === 'loading' ? 0 : 14 }}>
        {OPTIONS.map(({ key, label }) => (
          <label key={key} className="c-switch">
            <span>{label}</span>
            <input type="checkbox" role="switch" checked={prefs[key]} onChange={() => toggle(key)} />
          </label>
        ))}
      </div>
      {failed && <p className="c-field__error" role="alert">Le réglage n’a pas été enregistré. Réessaie.</p>}
    </div>
  )
}
