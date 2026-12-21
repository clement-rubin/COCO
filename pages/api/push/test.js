import * as webpush from 'web-push'
import { getAdminClient } from '../../../lib/supabaseAdmin'
import { logError } from '../../../utils/logger'

async function userFrom(req, admin) {
  const header = req.headers.authorization || ''
  const token = header.startsWith('Bearer ') ? header.slice(7).trim() : null
  if (!token) return null
  const { data, error } = await admin.auth.getUser(token)
  return error ? null : data?.user || null
}

/**
 * Envoie une notification de test aux appareils de la personne connectée, sans
 * passer par la table notifications. Renvoie un journal lisible pour le diagnostic
 * (jamais de clé, ni d'adresse complète d'abonnement : seulement le service push).
 */
export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' })

  const log = []
  try {
    const admin = getAdminClient()
    const user = await userFrom(req, admin)
    if (!user) return res.status(401).json({ error: 'Unauthorized' })
    log.push('Session reconnue.')

    const publicKey = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY
    const privateKey = process.env.VAPID_PRIVATE_KEY
    const subject = process.env.VAPID_SUBJECT
    const missing = [
      !publicKey && 'NEXT_PUBLIC_VAPID_PUBLIC_KEY',
      !privateKey && 'VAPID_PRIVATE_KEY',
      !subject && 'VAPID_SUBJECT'
    ].filter(Boolean)
    if (missing.length) {
      log.push(`Variables manquantes côté serveur : ${missing.join(', ')}.`)
      return res.status(500).json({ error: 'VAPID is not configured', log })
    }

    const { data: subscriptions, error } = await admin
      .from('push_subscriptions').select('id, endpoint, p256dh, auth').eq('user_id', user.id)
    if (error) throw error
    log.push(`${subscriptions.length} appareil(s) enregistré(s) pour ton compte.`)
    if (!subscriptions.length) return res.status(200).json({ sent: 0, removed: 0, log })

    webpush.setVapidDetails(subject, publicKey, privateKey)
    const payload = JSON.stringify({
      title: 'COCO · test',
      body: 'Si tu lis ça, les notifications fonctionnent.',
      url: '/profil',
      tag: 'coco-test',
      type: 'test'
    })

    const expired = []
    let sent = 0
    await Promise.all(subscriptions.map(async (subscription) => {
      const host = new URL(subscription.endpoint).hostname
      try {
        await webpush.sendNotification(
          { endpoint: subscription.endpoint, keys: { p256dh: subscription.p256dh, auth: subscription.auth } },
          payload,
          { TTL: 60 }
        )
        sent++
        log.push(`${host} : accepté par le service push.`)
      } catch (sendError) {
        const reason = String(sendError?.body || sendError?.message || '').slice(0, 120)
        log.push(`${host} : refus ${sendError?.statusCode || '?'} ${reason}`.trim())
        if (sendError?.statusCode === 404 || sendError?.statusCode === 410) expired.push(subscription.id)
      }
    }))

    if (expired.length) {
      await admin.from('push_subscriptions').delete().in('id', expired)
      log.push(`${expired.length} appareil(s) expiré(s) retiré(s) : réactive les notifications.`)
    }

    return res.status(200).json({ sent, removed: expired.length, log })
  } catch (error) {
    logError('Push test failed', error)
    log.push(`Erreur serveur : ${String(error?.message || error).slice(0, 120)}`)
    return res.status(500).json({ error: 'Push test failed', log })
  }
}
