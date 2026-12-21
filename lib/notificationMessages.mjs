/**
 * Règles pures des notifications, partagées par la cloche (navigateur),
 * l'envoi du push (serveur) et les tests. Aucun import : ce fichier doit
 * rester utilisable tel quel par Node et par Next.
 */

// Type de notification (colonne `type`) -> réglage de l'utilisateur
export const PREF_BY_TYPE = {
  recipe_liked: 'likes',
  recipe_commented: 'comments',
  friend_request: 'friends',
  friend_accepted: 'friends',
  friend_posted: 'friend_posts'
}

// Identiques aux valeurs par défaut de la table notification_prefs
export const DEFAULT_PREFS = { likes: true, comments: true, friends: true, friend_posts: false }

export function wantsPush(type, prefs) {
  const key = PREF_BY_TYPE[type]
  if (!key) return false
  return { ...DEFAULT_PREFS, ...(prefs || {}) }[key] === true
}

// Filtre de la cloche : likes | comments | friends | other
export function filterOf(type, data) {
  if (type === 'recipe_liked' || type === 'recipe_liked_stats') return 'likes'
  if (type === 'recipe_commented' || data?.type === 'comment') return 'comments'
  if (type === 'friend_request' || type === 'friend_accepted' || type === 'friend_posted') return 'friends'
  return 'other'
}

// Écran à ouvrir au clic ; null s'il n'y en a pas
export function notificationTarget(type, data) {
  const info = data || {}
  if (info.recipeId) {
    const comment = type === 'recipe_commented' || info.type === 'comment'
    return `/recipe/${info.recipeId}${comment ? '#comments' : ''}`
  }
  if (type === 'friend_request') return '/amis?tab=demandes'
  if (type === 'friend_accepted') return '/amis'
  if (type === 'trophy') return '/profil?tab=trophies'
  return null
}

// Un push web est limité à ~4 Ko : on borne les textes
function clip(text, max) {
  const value = String(text ?? '')
  return value.length > max ? value.slice(0, max - 1) + '…' : value
}

// Contenu envoyé au service worker
export function pushPayload(record) {
  return {
    title: clip(record.title, 120),
    body: clip(record.body, 200),
    url: notificationTarget(record.type, record.data) || '/',
    tag: record.id,
    type: record.type
  }
}
