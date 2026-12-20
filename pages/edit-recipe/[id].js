import { useCallback, useEffect, useState } from 'react'
import Head from 'next/head'
import Link from 'next/link'
import { useRouter } from 'next/router'
import { useAuth } from '../../components/AuthContext'
import DishForm from '../../components/DishForm'
import { BackButton, Empty, ErrorNote, Loading, PageBand, refreshSeason, toast } from '../../components/ui'
import { authFetch } from '../../utils/authFetch'
import { uploadImageToSupabaseAndGetUrl } from '../../utils/imageUtils'
import { logError } from '../../utils/logger'
import { canUserEditRecipe } from '../../utils/profileUtils'

export default function EditRecipe() {
  const router = useRouter()
  const { id } = router.query
  const { user, loading } = useAuth()
  const [recipe, setRecipe] = useState(null)
  const [state, setState] = useState('loading')

  const load = useCallback(async () => {
    setState('loading')
    try {
      const response = await fetch(`/api/recipes/${id}`)
      if (response.status === 404) return setState('missing')
      if (!response.ok) throw new Error(`HTTP ${response.status}`)
      const data = await response.json()
      if (!canUserEditRecipe(data.user_id, user.id)) return setState('forbidden')
      setRecipe(data)
      return setState('ready')
    } catch (error) {
      logError('Chargement du plat à modifier', error, { recipeId: id })
      return setState('error')
    }
  }, [id, user?.id])

  useEffect(() => {
    if (loading || !id) return
    if (!user) router.replace(`/login?redirect=${encodeURIComponent(`/edit-recipe/${id}`)}`)
    else load()
  }, [loading, user?.id, id, load])

  const save = async ({ mode, values, file }) => {
    try {
      const response = await authFetch('/api/recipes', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...values,
          ...(file ? { image: await uploadImageToSupabaseAndGetUrl(file) } : {}),
          ...(mode === 'quick' ? { category: 'Photo partagée' } : {}),
          form_mode: mode,
          id: recipe.id,
          user_id: recipe.user_id
        })
      })
      if (!response.ok) throw new Error(`HTTP ${response.status}`)
      refreshSeason()
      toast('Modifications enregistrées')
      router.replace(`/recipe/${recipe.id}`)
    } catch (error) {
      logError('Modification du plat', error, { recipeId: recipe.id })
      throw error
    }
  }

  return (
    <div className="c-page">
      <Head><title>Modifier ton plat · COCO</title></Head>
      <PageBand title="Modifier ton plat" sub={recipe?.title} back={<BackButton label="Fermer" icon="close" fallback={id ? `/recipe/${id}` : '/mes-recettes'} />} />
      {state === 'loading' && <Loading />}
      {state === 'error' && <ErrorNote style={{ margin: 16 }} onRetry={load}>Ce plat n’a pas pu se charger.</ErrorNote>}
      {(state === 'missing' || state === 'forbidden') && (
        <Empty style={{ margin: 16 }} title={state === 'missing' ? 'Ce plat n’existe plus' : 'Ce plat n’est pas à toi'} action={<Link className="c-btn" href="/mes-recettes">Voir mes recettes</Link>}>
          {state === 'missing' ? 'Il a peut-être été supprimé.' : 'Seule la personne qui l’a publié peut le modifier.'}
        </Empty>
      )}
      {state === 'ready' && (
        <DishForm recipe={recipe} onSubmit={save}>
          {({ sending }) => (
            <div className="c-dish__bar">
              <button type="submit" className="c-btn c-btn--lg c-btn--block" disabled={sending}>{sending ? 'Enregistrement…' : 'Enregistrer'}</button>
            </div>
          )}
        </DishForm>
      )}
    </div>
  )
}
