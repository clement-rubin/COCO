import { getAdminClient } from '../../../lib/supabaseAdmin'
import { logError } from '../../../utils/logger'

async function userFrom(req, admin) {
  const header = req.headers.authorization || ''
  const token = header.startsWith('Bearer ') ? header.slice(7).trim() : null
  if (!token) return null
  const { data, error } = await admin.auth.getUser(token)
  return error ? null : data?.user || null
}

const MAX_DEVICES = 10
const PUSH_HOSTS = ['fcm.googleapis.com', 'updates.push.services.mozilla.com', 'web.push.apple.com']
const PUSH_HOST_SUFFIXES = ['.push.apple.com', '.notify.windows.com']

// Seuls les services push des navigateurs sont acceptés (sinon le serveur
// enverrait des requêtes vers n'importe quelle adresse).
function validSubscription(subscription) {
  const { endpoint, keys } = subscription || {}
  if (typeof endpoint !== 'string' || !endpoint || endpoint.length > 1000) return false
  if (typeof keys?.p256dh !== 'string' || !keys.p256dh || keys.p256dh.length > 200) return false
  if (typeof keys?.auth !== 'string' || !keys.auth || keys.auth.length > 200) return false
  let url
  try {
    url = new URL(endpoint)
  } catch {
    return false
  }
  if (url.protocol !== 'https:') return false
  const host = url.hostname.toLowerCase()
  return PUSH_HOSTS.includes(host) || PUSH_HOST_SUFFIXES.some((suffix) => host.endsWith(suffix))
}

export default async function handler(req, res) {
  if (req.method !== 'POST' && req.method !== 'DELETE') return res.status(405).json({ error: 'Method not allowed' })

  try {
    const admin = getAdminClient()
    const user = await userFrom(req, admin)
    if (!user) return res.status(401).json({ error: 'Unauthorized' })

    if (req.method === 'POST') {
      const subscription = req.body?.subscription
      if (!validSubscription(subscription)) return res.status(400).json({ error: 'Invalid subscription' })
      const { endpoint, keys } = subscription

      // 10 appareils au maximum par personne : on oublie les plus anciens
      const { data: existing, error: listError } = await admin
        .from('push_subscriptions').select('id, endpoint, created_at')
        .eq('user_id', user.id).order('created_at', { ascending: true })
      if (listError) throw listError
      const rows = existing || []
      if (!rows.some((row) => row.endpoint === endpoint) && rows.length >= MAX_DEVICES) {
        const stale = rows.slice(0, rows.length - (MAX_DEVICES - 1)).map((row) => row.id)
        const { error: pruneError } = await admin.from('push_subscriptions').delete().in('id', stale)
        if (pruneError) throw pruneError
      }

      const { error } = await admin.from('push_subscriptions').upsert({
        user_id: user.id,
        endpoint,
        p256dh: keys.p256dh,
        auth: keys.auth,
        user_agent: String(req.headers['user-agent'] || '').slice(0, 200)
      }, { onConflict: 'endpoint' })
      if (error) throw error
      return res.status(200).json({ ok: true })
    }

    const endpoint = req.body?.endpoint
    if (!endpoint) return res.status(400).json({ error: 'Missing endpoint' })
    const { error } = await admin.from('push_subscriptions').delete().eq('endpoint', endpoint).eq('user_id', user.id)
    if (error) throw error
    return res.status(200).json({ ok: true })
  } catch (error) {
    logError('Push subscription failed', error)
    return res.status(500).json({ error: 'Subscription failed' })
  }
}
