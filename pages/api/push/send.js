import crypto from 'node:crypto'
import * as webpush from 'web-push'
import { getAdminClient } from '../../../lib/supabaseAdmin'
import { pushPayload, wantsPush } from '../../../lib/notificationMessages.mjs'
import { logError } from '../../../utils/logger'

function sameSecret(received, expected) {
  const a = Buffer.from(String(received || ''))
  const b = Buffer.from(String(expected || ''))
  return a.length > 0 && a.length === b.length && crypto.timingSafeEqual(a, b)
}

export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' })
  if (!sameSecret(req.headers['x-webhook-secret'], process.env.PUSH_WEBHOOK_SECRET)) {
    return res.status(401).json({ error: 'Unauthorized' })
  }

  const publicKey = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY
  const privateKey = process.env.VAPID_PRIVATE_KEY
  const subject = process.env.VAPID_SUBJECT
  if (!publicKey || !privateKey || !subject) return res.status(500).json({ error: 'VAPID is not configured' })

  if (req.body?.type !== 'INSERT' || req.body?.table !== 'notifications') {
    return res.status(400).json({ error: 'Invalid payload' })
  }
  const notificationId = req.body?.record?.id
  if (!notificationId) return res.status(400).json({ error: 'Invalid payload' })

  try {
    const admin = getAdminClient()

    // On ne fait pas confiance au corps reçu : on relit la ligne en base
    const { data: record, error: recordError } = await admin
      .from('notifications').select('id, target_user_id, type, title, body, data')
      .eq('id', notificationId).maybeSingle()
    if (recordError) throw recordError
    if (!record?.target_user_id || !record?.type) return res.status(200).json({ sent: 0, skipped: 'not-found' })

    const { data: prefs, error: prefsError } = await admin
      .from('notification_prefs').select('*').eq('user_id', record.target_user_id).maybeSingle()
    // Une lecture ratée ne doit pas retomber sur les valeurs par défaut
    if (prefsError) throw prefsError
    if (!wantsPush(record.type, prefs)) return res.status(200).json({ sent: 0, skipped: 'preferences' })

    const { data: subscriptions, error } = await admin
      .from('push_subscriptions').select('id, endpoint, p256dh, auth').eq('user_id', record.target_user_id)
    if (error) throw error
    if (!subscriptions?.length) return res.status(200).json({ sent: 0, skipped: 'no-device' })

    webpush.setVapidDetails(subject, publicKey, privateKey)

    const payload = JSON.stringify(pushPayload(record))
    const expired = []
    let sent = 0

    await Promise.all(subscriptions.map(async (subscription) => {
      try {
        await webpush.sendNotification(
          { endpoint: subscription.endpoint, keys: { p256dh: subscription.p256dh, auth: subscription.auth } },
          payload,
          { TTL: 86400 }
        )
        sent++
      } catch (sendError) {
        // 404 / 410 : l'appareil s'est désabonné, on l'oublie
        if (sendError.statusCode === 404 || sendError.statusCode === 410) expired.push(subscription.id)
        else logError('Push send failed', sendError, { statusCode: sendError.statusCode })
      }
    }))

    if (expired.length) await admin.from('push_subscriptions').delete().in('id', expired)

    return res.status(200).json({ sent, removed: expired.length })
  } catch (error) {
    logError('Push webhook failed', error)
    return res.status(500).json({ error: 'Push failed' })
  }
}
