import { useEffect, useRef, useState } from 'react'
import { useAuth } from './AuthContext'
import usePush from '../hooks/usePush'
import { supabase } from '../lib/supabase'
import { DEFAULT_PREFS } from '../lib/notificationMessages.mjs'
import { describePush, sendTestPush, syncPush } from '../lib/push'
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
  const [testing, setTesting] = useState(false)
  const [testLog, setTestLog] = useState([])
  const [testResult, setTestResult] = useState('')
  const [copied, setCopied] = useState(false)

  // Envoie une vraie notification à cet appareil et garde le détail dans un journal replié
  const runTest = async () => {
    setTesting(true)
    setTestResult('')
    setCopied(false)
    const lines = []
    const log = (text) => {
      lines.push(`${new Date().toLocaleTimeString('fr-FR')}  ${text}`)
      setTestLog([...lines])
    }
    try {
      const info = await describePush()
      log(`Appareil : iOS ${info.ios ? 'oui' : 'non'}, app installée ${info.installed ? 'oui' : 'non'}`)
      log(`Autorisation : ${info.permission}`)
      log(`Service worker : ${info.scope || 'aucun'}`)
      log(`Abonnement du navigateur : ${info.endpointHost || 'aucun'}`)
      log(`Clé VAPID publique dans l’app : ${info.vapidKey ? 'présente' : 'ABSENTE'}`)
      log(`Appareil (ré)enregistré sur le serveur : ${(await syncPush()) ? 'oui' : 'non'}`)
      log('Envoi de la notification de test…')

      const { status, data } = await sendTestPush()
      log(`Serveur : HTTP ${status}`)
      ;(data?.log || []).forEach((line) => log(`  ${line}`))
      if (data?.error) log(`Erreur : ${data.error}`)

      if (status === 401) setTestResult('Ta session a expiré. Reconnecte-toi puis réessaie.')
      else if (data?.sent > 0) setTestResult('Notification envoyée. Si tu ne la vois pas, quitte l’app et réessaie.')
      else if (status === 200) setTestResult('Aucun appareil enregistré. Désactive puis réactive les notifications.')
      else setTestResult('L’envoi a échoué. Ouvre le journal pour voir pourquoi.')
    } catch (error) {
      log(`Erreur : ${error?.message || error}`)
      setTestResult('L’envoi a échoué. Ouvre le journal pour voir pourquoi.')
    } finally {
      setTesting(false)
    }
  }

  const copyLog = async () => {
    try {
      await navigator.clipboard.writeText(testLog.join('\n'))
      setCopied(true)
    } catch {
      setCopied(false)
    }
  }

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
      {push.state === 'on' && (
        <div style={{ marginTop: 12 }}>
          <button type="button" className="c-btn c-btn--tint c-btn--sm" onClick={runTest} disabled={testing}>
            {testing ? 'Envoi…' : 'Envoyer une notification de test'}
          </button>
          {testResult && <p className="c-note" role="status" style={{ marginTop: 10 }}>{testResult}</p>}
          {testLog.length > 0 && (
            <details style={{ marginTop: 10 }}>
              <summary style={{ cursor: 'pointer', fontSize: 13, color: 'var(--muted)' }}>Journal technique</summary>
              <pre style={{ marginTop: 8, whiteSpace: 'pre-wrap', overflowWrap: 'anywhere', fontSize: 12, lineHeight: 1.5 }}>{testLog.join('\n')}</pre>
              <button type="button" className="c-link" onClick={copyLog}>{copied ? 'Copié' : 'Copier le journal'}</button>
            </details>
          )}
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
