import { useEffect } from 'react'
import Head from 'next/head'
import { useRouter } from 'next/router'
import { useAuth } from '../components/AuthContext'
import DishForm from '../components/DishForm'
import { BackButton, Loading, PageBand, Produce, refreshSeason, toast, useSeason, useSeasonData } from '../components/ui'
import { PRODUCE } from '../lib/produce'
import { RULES, previewXp } from '../lib/season'
import { authFetch } from '../utils/authFetch'
import { uploadImageToSupabaseAndGetUrl } from '../utils/imageUtils'
import { logError, logUserInteraction } from '../utils/logger'

async function authorName(user) {
  try {
    const response = await fetch(`/api/profile?user_id=${user.id}`)
    const profile = response.ok ? await response.json() : null
    if (profile?.display_name) return profile.display_name
  } catch {}
  return user.user_metadata?.display_name || user.email?.split('@')[0] || 'Un ami'
}

export default function Publier() {
  const router = useRouter()
  const { user, loading } = useAuth()
  const season = useSeason()
  const { week } = season
  const { data } = useSeasonData()
  const mine = data?.ranking.find(r => r.user_id === user?.id)?.count || 0
  const challenge = PRODUCE[week.challenge]

  useEffect(() => {
    if (!loading && !user) router.replace(`/login?redirect=${encodeURIComponent(router.asPath)}`)
  }, [loading, user, router])

  const publish = async ({ mode, values, file, produce }) => {
    try {
      const image = file ? await uploadImageToSupabaseAndGetUrl(file) : null
      const response = await authFetch('/api/recipes', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...values, image, author: await authorName(user), user_id: user.id, formMode: mode })
      })
      if (!response.ok) {
        const error = new Error(`Publication refusée (${response.status})`)
        if (response.status === 413) error.userMessage = 'La photo est trop lourde. Choisis-en une plus légère.'
        if (response.status === 401 || response.status === 403) error.userMessage = 'Ta session a expiré. Reconnecte-toi, puis publie à nouveau.'
        throw error
      }
      const created = await response.json()
      logUserInteraction('RECIPE_CREATED', 'publier', { recipeId: created.id, mode })
      refreshSeason()
      toast(`C’est publié : +${previewXp(produce).xp} XP`)
      router.replace(`/recipe/${created.id}`)
    } catch (error) {
      logError('Publication échouée', error)
      throw error
    }
  }

  const asked = typeof router.query.produit === 'string' && PRODUCE[router.query.produit] ? [router.query.produit] : []

  return (
    <div className="c-page">
      <Head><title>Publier un plat · COCO</title></Head>
      <PageBand
        title="Publier un plat" back={<BackButton label="Fermer" icon="close" />}
        sub={`Semaine ${week.number} · défi ${challenge.name.toLowerCase()} en cours`}
      />
      {!user || !router.isReady ? <Loading /> : (
        <DishForm initialProduce={asked} onSubmit={publish}>
          {({ produce, sending }) => {
            const gain = previewXp(produce)
            const art = gain.challenge ? week.challenge : produce.find(id => season.produce.includes(id))
            return (
              <>
                {gain.seasonal && (
                  <div className="c-bonus" role="status">
                    <span><Produce id={art} size={36} /></span>
                    <p><b>Plat de saison · XP doublée</b>{gain.challenge ? `Et il compte pour le défi ${challenge.name.toLowerCase()} de la semaine.` : `Avec ${challenge.de}, il compterait aussi pour le défi.`}</p>
                  </div>
                )}
                <div className="c-dish__bar">
                  <div className="c-dish__goal">
                    <span>Objectif de saison après ce plat</span>
                    <b>{data ? `${mine + 1} / ${RULES.goalPersonal}` : ''}</b>
                  </div>
                  <button type="submit" className="c-btn c-btn--lg c-btn--block" disabled={sending}>
                    {sending ? 'Envoi en cours…' : `Publier · +${gain.xp} XP`}
                  </button>
                </div>
              </>
            )
          }}
        </DishForm>
      )}
    </div>
  )
}
