import { useCallback, useEffect, useRef, useState } from 'react'
import { useAuth } from '../components/AuthContext'
import { disablePush, enablePush, getPushState, syncPush } from '../lib/push'

const ENABLE_ERROR = 'Impossible d’activer les notifications. Réessaie.'
const DISABLE_ERROR = 'Impossible de désactiver les notifications. Réessaie.'

/** État du push sur cet appareil + actions. state : loading | unsupported | needs-install | denied | off | on */
export default function usePush() {
  const { user } = useAuth()
  const userId = user?.id
  const [state, setState] = useState('loading')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)
  const syncedFor = useRef(null)

  const refresh = useCallback(async () => {
    try { setState(await getPushState()) } catch { setState('unsupported') }
  }, [])

  useEffect(() => { refresh() }, [refresh])

  // Appareil déjà abonné : on le rattache à l'utilisateur connecté (une fois par utilisateur).
  // Si le serveur refuse, l'abonnement n'est plus valable : on propose de réactiver.
  useEffect(() => {
    if (state !== 'on' || !userId || syncedFor.current === userId) return
    syncedFor.current = userId
    syncPush().then((ok) => { if (!ok) setState('off') })
  }, [state, userId])

  const run = (action, failure) => async () => {
    setBusy(true)
    setError(null)
    try {
      await action()
    } catch (err) {
      // Permission refusée : l'état « denied » l'explique déjà
      if (err?.message !== 'permission-denied') setError(failure)
    } finally {
      setBusy(false)
      refresh()
    }
  }

  return {
    state,
    busy,
    error,
    enable: run(enablePush, ENABLE_ERROR),
    disable: run(disablePush, DISABLE_ERROR)
  }
}
