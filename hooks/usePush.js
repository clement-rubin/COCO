import { useCallback, useEffect, useState } from 'react'
import { disablePush, enablePush, getPushState } from '../lib/push'

/** État du push sur cet appareil + actions. state : loading | unsupported | needs-install | denied | off | on */
export default function usePush() {
  const [state, setState] = useState('loading')
  const [busy, setBusy] = useState(false)

  const refresh = useCallback(async () => {
    try { setState(await getPushState()) } catch { setState('unsupported') }
  }, [])

  useEffect(() => { refresh() }, [refresh])

  const run = (action) => async () => {
    setBusy(true)
    try { await action() } catch {} finally { setBusy(false); refresh() }
  }

  return { state, busy, enable: run(enablePush), disable: run(disablePush) }
}
