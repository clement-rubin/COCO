import { useCallback, useEffect, useState } from 'react'
import { canManuallyUnlockTrophy, getTrophyProgress, getUserTrophies, manuallyUnlockTrophy, syncAllTrophies } from '../utils/trophyUtils'
import { logError } from '../utils/logger'
import { Bar, ErrorNote, Icon, Loading, toast } from './ui'

const ICONS = {
  first_recipe: 'pan', recipe_collector: 'book', master_chef: 'trophy',
  first_friend: 'user', social_butterfly: 'users', social_influencer: 'users',
  profile_complete: 'check', early_adopter: 'clock', welcome_aboard: 'home'
}
const RARITY = { common: 'Courant', uncommon: 'Peu courant', rare: 'Rare', epic: 'Épique', legendary: 'Légendaire' }

/** Trophées d'une personne : gagnés, puis à gagner avec leur avancement. */
export default function Trophies({ userId, onChange }) {
  const [data, setData] = useState(null)
  const [progress, setProgress] = useState({})
  const [failed, setFailed] = useState(false)
  const [busy, setBusy] = useState(null)

  const load = useCallback(async (sync) => {
    setFailed(false)
    try {
      if (sync) {
        const { newTrophies = [] } = await syncAllTrophies(userId)
        if (newTrophies.length) {
          toast(newTrophies.length === 1 ? `Nouveau trophée : ${newTrophies[0].name}` : `${newTrophies.length} nouveaux trophées`)
          onChange?.()
        }
      }
      const [trophies, next] = await Promise.all([getUserTrophies(userId), getTrophyProgress(userId)])
      setData(trophies)
      setProgress(Object.fromEntries((next || []).map(t => [t.id, t])))
    } catch (error) {
      logError('Trophées', error)
      setFailed(true)
    }
  }, [userId, onChange])

  useEffect(() => { load(true) }, [load])

  const unlock = async (trophy) => {
    setBusy(trophy.id)
    try {
      const check = await canManuallyUnlockTrophy(userId, trophy.id)
      const result = check.canUnlock ? await manuallyUnlockTrophy(userId, trophy.id) : null
      if (!result?.success) throw new Error(check.reason || result?.error)
      toast(`Trophée gagné : ${trophy.name}`)
      onChange?.()
      await load()
    } catch (error) {
      logError('Déblocage du trophée', error)
      toast('Ce trophée n’a pas pu être débloqué. Réessaie.')
    } finally {
      setBusy(null)
    }
  }

  if (failed) return <ErrorNote onRetry={() => load(true)}>Les trophées n’ont pas pu se charger.</ErrorNote>
  if (!data) return <Loading label="On astique les trophées" />

  return (
    <ul className="c-card c-trophies">
      {data.unlocked.map(trophy => (
        <li key={trophy.id}>
          <span className="c-trophies__icon" data-won><Icon name={ICONS[trophy.id] || 'trophy'} size={22} /></span>
          <div style={{ flex: 1, minWidth: 0 }}>
            <b>{trophy.name}</b>
            <p className="c-muted c-small">{trophy.description} · {RARITY[trophy.rarity] || trophy.rarity}</p>
            <p className="c-muted c-small">Gagné le {new Date(trophy.unlockedAt).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' })}</p>
          </div>
          <span className="c-xp">+{trophy.pointsEarned} XP</span>
        </li>
      ))}
      {data.locked.map(trophy => {
        const step = progress[trophy.id]
        const ready = step?.progressPercent >= 100
        return (
          <li key={trophy.id}>
            <span className="c-trophies__icon"><Icon name={ICONS[trophy.id] || 'trophy'} size={22} /></span>
            <div style={{ flex: 1, minWidth: 0 }}>
              <b>{trophy.name}</b>
              <p className="c-muted c-small">{trophy.description} · {RARITY[trophy.rarity] || trophy.rarity}</p>
              {ready
                ? <button type="button" className="c-btn c-btn--sm" style={{ marginTop: 8 }} disabled={busy === trophy.id} onClick={() => unlock(trophy)}>{busy === trophy.id ? 'Un instant…' : 'Récupérer'}</button>
                : step && <Bar value={step.progressPercent} label={`Avancement de ${trophy.name}`} />}
            </div>
            <span className="c-xp c-xp--base">+{trophy.points} XP</span>
          </li>
        )
      })}
    </ul>
  )
}
