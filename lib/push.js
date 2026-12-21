import { authFetch } from '../utils/authFetch'

const PUBLIC_KEY = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY

function keyToBytes(base64) {
  const padded = base64 + '='.repeat((4 - (base64.length % 4)) % 4)
  const raw = atob(padded.replace(/-/g, '+').replace(/_/g, '/'))
  return Uint8Array.from(raw, (char) => char.charCodeAt(0))
}

// iPadOS se présente comme un Mac : on le reconnaît à son écran tactile
const isIOS = () => /iphone|ipad|ipod/i.test(navigator.userAgent)
  || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)
const isInstalled = () => window.matchMedia('(display-mode: standalone)').matches || navigator.standalone === true

/**
 * État du push sur cet appareil :
 * loading n'existe pas ici (voir usePush) ; unsupported | needs-install | denied | off | on
 */
export async function getPushState() {
  // Sur iPhone, le push n'existe qu'une fois COCO ajoutée à l'écran d'accueil
  if (isIOS() && !isInstalled()) return 'needs-install'
  if (!('serviceWorker' in navigator) || !('PushManager' in window) || !('Notification' in window) || !PUBLIC_KEY) {
    return 'unsupported'
  }
  if (Notification.permission === 'denied') return 'denied'

  const registration = await navigator.serviceWorker.getRegistration()
  const subscription = registration ? await registration.pushManager.getSubscription() : null
  return subscription && Notification.permission === 'granted' ? 'on' : 'off'
}

const json = { 'Content-Type': 'application/json' }

// À appeler depuis un clic : iOS exige un geste de l'utilisateur
export async function enablePush() {
  const permission = await Notification.requestPermission()
  if (permission !== 'granted') throw new Error('permission-denied')

  const registration = await navigator.serviceWorker.register('/sw.js')
  await navigator.serviceWorker.ready

  const subscription = (await registration.pushManager.getSubscription())
    || await registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyToBytes(PUBLIC_KEY) })

  const response = await authFetch('/api/push/subscription', {
    method: 'POST', headers: json, body: JSON.stringify({ subscription: subscription.toJSON() })
  })
  if (!response.ok) {
    await subscription.unsubscribe()
    throw new Error('subscribe-failed')
  }
}

/**
 * Renvoie l'abonnement de cet appareil au serveur (upsert sur l'endpoint : il
 * rattache aussi l'appareil à l'utilisateur connecté). Ne lève jamais.
 */
export async function syncPush() {
  try {
    if (!('serviceWorker' in navigator) || !('Notification' in window) || Notification.permission !== 'granted') return false
    const registration = await navigator.serviceWorker.getRegistration()
    const subscription = registration ? await registration.pushManager.getSubscription() : null
    if (!subscription) return false

    const response = await authFetch('/api/push/subscription', {
      method: 'POST', headers: json, body: JSON.stringify({ subscription: subscription.toJSON() })
    })
    return response.ok
  } catch {
    return false
  }
}

/** À la déconnexion : retire cet appareil du serveur puis du navigateur. Ne lève jamais. */
export async function forgetPush() {
  try {
    if (!('serviceWorker' in navigator)) return
    const registration = await navigator.serviceWorker.getRegistration()
    const subscription = registration ? await registration.pushManager.getSubscription() : null
    if (!subscription) return

    try {
      await authFetch('/api/push/subscription', {
        method: 'DELETE', headers: json, body: JSON.stringify({ endpoint: subscription.endpoint })
      })
    } catch {}
    await subscription.unsubscribe()
  } catch {}
}

export async function disablePush() {
  const registration = await navigator.serviceWorker.getRegistration()
  const subscription = registration ? await registration.pushManager.getSubscription() : null
  if (!subscription) return

  await authFetch('/api/push/subscription', {
    method: 'DELETE', headers: json, body: JSON.stringify({ endpoint: subscription.endpoint })
  })
  await subscription.unsubscribe()
}
