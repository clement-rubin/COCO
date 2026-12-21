import { getAdminClient } from '../../../lib/supabaseAdmin'
import { logError } from '../../../utils/logger'

async function userFrom(req, admin) {
  const header = req.headers.authorization || ''
  const token = header.startsWith('Bearer ') ? header.slice(7).trim() : null
  if (!token) return null
  const { data, error } = await admin.auth.getUser(token)
  return error ? null : data?.user || null
}

export default async function handler(req, res) {
  if (req.method !== 'POST' && req.method !== 'DELETE') return res.status(405).json({ error: 'Method not allowed' })

  try {
    const admin = getAdminClient()
    const user = await userFrom(req, admin)
    if (!user) return res.status(401).json({ error: 'Unauthorized' })

    if (req.method === 'POST') {
      const { endpoint, keys } = req.body?.subscription || {}
      if (!endpoint || !keys?.p256dh || !keys?.auth) return res.status(400).json({ error: 'Invalid subscription' })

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
