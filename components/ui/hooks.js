import { useCallback, useEffect, useState } from 'react'
import { getSeasonInfo } from '../../lib/season'
import { computeXp, getLevel } from '../../lib/level'
import { getUserStatsComplete } from '../../utils/profileUtils'
import { getUserTrophies } from '../../utils/trophyUtils'

// Une page statique peut avoir été générée un autre jour. Pendant l'hydratation
// on reprend donc la date du rendu (data-rendered-at, posé par _document), puis
// on passe à la date réelle.
let hydrated = false
export const markHydrated = () => { hydrated = true }

// Vrai dès qu'on a changé d'écran dans l'app : le bouton Retour peut alors reculer
let navigated = false
export const markNavigated = () => { navigated = true }
export const hasNavigated = () => navigated

const firstDate = () => {
  if (typeof document === 'undefined' || hydrated) return new Date()
  const renderedAt = document.documentElement.dataset.renderedAt
  return renderedAt ? new Date(renderedAt) : new Date()
}

export function useNow() {
  const [now, setNow] = useState(firstDate)
  useEffect(() => {
    setNow(new Date())
    const onVisible = () => { if (!document.hidden) setNow(new Date()) }
    document.addEventListener('visibilitychange', onVisible)
    return () => document.removeEventListener('visibilitychange', onVisible)
  }, [])
  return now
}

export function useSeason() {
  return getSeasonInfo(useNow())
}

let shared = null
let pending = null
const CHANGED = 'coco:season'

function fetchSeason(force) {
  if (shared && !force && Date.now() - shared.at < 45000) return Promise.resolve(shared.data)
  if (!pending) {
    pending = fetch(`/api/season${force ? `?t=${Date.now()}` : ''}`)
      .then(res => {
        if (!res.ok) throw new Error(`season ${res.status}`)
        return res.json()
      })
      .then(data => {
        shared = { at: Date.now(), data }
        window.dispatchEvent(new Event(CHANGED))
        return data
      })
      .finally(() => { pending = null })
  }
  return pending
}

/** À appeler après une publication ou une suppression. */
export const refreshSeason = () => fetchSeason(true).catch(() => {})

export function useSeasonData(initial = null) {
  const [data, setData] = useState(initial)
  const [error, setError] = useState(false)

  const load = useCallback(() => {
    setError(false)
    fetchSeason(false).then(setData).catch(() => setError(true))
  }, [])

  useEffect(() => {
    const onChange = () => { if (shared) setData(shared.data) }
    window.addEventListener(CHANGED, onChange)
    load()
    return () => window.removeEventListener(CHANGED, onChange)
  }, [load])

  return { data, error: error && !data, retry: load }
}

/** Niveau d'une personne : même calcul sur Saison, Profil et Publier. */
export function useLevel(userId, seasonData) {
  const [stats, setStats] = useState(null)

  useEffect(() => {
    setStats(null)
    if (!userId) return undefined
    let alive = true
    Promise.all([getUserStatsComplete(userId), getUserTrophies(userId)]).then(([base, trophies]) => {
      if (alive) setStats({ ...base, trophyPoints: trophies?.totalPoints || 0, trophies })
    }).catch(() => {})
    return () => { alive = false }
  }, [userId])

  if (!stats || !seasonData) return { stats, level: null }
  const seasonBonus = seasonData.bonusXp?.[userId] || 0
  return { stats, level: getLevel(computeXp({ ...stats, seasonBonus })) }
}
