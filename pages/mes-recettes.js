import { useCallback, useEffect, useState } from 'react'
import Head from 'next/head'
import Link from 'next/link'
import { useRouter } from 'next/router'
import { useAuth } from '../components/AuthContext'
import {
  ConfirmSheet, DishPhoto, Empty, ErrorNote, Icon, Loading, PageBand, SeasonBadge, Segmented, Sheet, plural, refreshSeason, toast
} from '../components/ui'
import { getDishInfo } from '../lib/season'
import { supabase } from '../lib/supabase'
import { logError } from '../utils/logger'
import { deleteUserRecipe } from '../utils/profileUtils'

const PAGE_SIZE = 20

export default function MesRecettes() {
  const router = useRouter()
  const { user, loading } = useAuth()
  const [filter, setFilter] = useState('all')
  const [dishes, setDishes] = useState(null)
  const [total, setTotal] = useState(0)
  const [failed, setFailed] = useState(false)
  const [busy, setBusy] = useState(false)
  const [selected, setSelected] = useState(null)
  const [removing, setRemoving] = useState(null)
  const userId = user?.id

  useEffect(() => {
    if (!loading && !user) router.replace(`/login?redirect=${encodeURIComponent('/mes-recettes')}`)
  }, [loading, user, router])

  const fetchFrom = useCallback(async (from) => {
    if (!userId) return
    setFailed(false)
    setBusy(true)
    let query = supabase.from('recipes')
      .select('id, title, image, ingredients, description, category, form_mode, likes_count, created_at', { count: 'exact' })
      .eq('user_id', userId).order('created_at', { ascending: false }).range(from, from + PAGE_SIZE - 1)
    if (filter === 'quick') query = query.eq('form_mode', 'quick')
    if (filter === 'complete') query = query.or('form_mode.neq.quick,form_mode.is.null')
    const { data, count, error } = await query
    setBusy(false)
    if (error) {
      logError('Mes recettes', error)
      setFailed(true)
      return
    }
    setDishes(prev => (from === 0 ? data : [...prev, ...data.filter(d => !prev.some(p => p.id === d.id))]))
    setTotal(count || 0)
  }, [userId, filter])

  useEffect(() => { setDishes(null); fetchFrom(0) }, [fetchFrom])

  const remove = async () => {
    setBusy(true)
    const done = await deleteUserRecipe(removing.id, userId)
    setBusy(false)
    if (done) {
      setDishes(prev => prev.filter(d => d.id !== removing.id))
      setTotal(n => n - 1)
      refreshSeason()
    }
    toast(done ? 'Plat supprimé' : 'La suppression n’est pas passée. Réessaie.')
    setRemoving(null)
  }

  return (
    <div className="c-page">
      <Head><title>Mes recettes · COCO</title></Head>
      <PageBand
        title="Mes recettes" back="/profil" sub={dishes ? plural(total, 'plat') : ' '}
        action={<Link href="/share-photo" className="c-iconbtn c-iconbtn--band" aria-label="Publier un plat"><Icon name="plus" /></Link>}
      />
      <Segmented
        label="Type de plat" style={{ margin: '16px 16px 0' }} value={filter} onChange={setFilter}
        options={[{ value: 'all', label: 'Tous' }, { value: 'quick', label: 'Photos' }, { value: 'complete', label: 'Recettes complètes' }]}
      />
      <div style={{ margin: '14px 16px 0' }}>
        {failed && <ErrorNote onRetry={() => fetchFrom(dishes?.length || 0)}>Tes plats n’ont pas pu se charger.</ErrorNote>}
        {!dishes && !failed && <Loading />}
        {dishes?.length === 0 && (
          <Empty
            title={filter === 'complete' ? 'Pas encore de recette complète' : filter === 'quick' ? 'Pas encore de photo' : 'Ton premier plat t’attend'}
            action={<Link className="c-btn" href="/share-photo"><Icon name="camera" size={18} />Publier un plat</Link>}
          >
            {filter === 'complete' ? 'Ajoute ingrédients et étapes pour que ton cercle puisse refaire ton plat.' : 'Une photo et un nom suffisent.'}
          </Empty>
        )}
        {dishes?.length > 0 && (
          <ul className="c-card c-people">
            {dishes.map(dish => {
              const { produce } = getDishInfo(dish)
              return (
                <li key={dish.id} className="c-person">
                  <Link href={`/recipe/${dish.id}`} className="c-person__main" style={{ minHeight: 92 }}>
                    <DishPhoto recipe={dish} className="c-thumb" style={{ width: 72, height: 72 }} sizes="72px" alt="" artSize={40} />
                    <span style={{ flex: 1, minWidth: 0 }}>
                      <b>{dish.title}</b>
                      <span className="c-muted c-small" style={{ display: 'block', marginTop: 2 }}>
                        {new Date(dish.created_at).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short', year: 'numeric' })}{dish.likes_count > 0 ? ` · ${dish.likes_count} j’aime` : ''}
                      </span>
                      <SeasonBadge tint produce={produce.slice(0, 1)} style={{ marginTop: 6 }} />
                    </span>
                  </Link>
                  <button type="button" className="c-iconbtn c-iconbtn--bare" aria-label={`Options de ${dish.title}`} aria-haspopup="dialog" onClick={() => setSelected(dish)}><Icon name="more" /></button>
                </li>
              )
            })}
          </ul>
        )}
        {dishes && dishes.length > 0 && dishes.length < total && (
          <button type="button" className="c-btn c-btn--plain c-btn--block" style={{ marginTop: 16 }} disabled={busy} onClick={() => fetchFrom(dishes.length)}>{busy ? 'Un instant…' : 'Voir plus'}</button>
        )}
      </div>

      <Sheet open={!!selected} onClose={() => setSelected(null)} title={selected?.title || ''}>
        <div className="c-menu">
          <Link href={`/recipe/${selected?.id}`}><Icon name="pan" />Voir le plat</Link>
          <Link href={`/edit-recipe/${selected?.id}`}><Icon name="edit" />Modifier</Link>
          <button type="button" className="c-menu__danger" onClick={() => { setRemoving(selected); setSelected(null) }}><Icon name="trash" />Supprimer</button>
        </div>
      </Sheet>
      <ConfirmSheet
        open={!!removing} onClose={() => setRemoving(null)} onConfirm={remove} busy={busy} title="Supprimer ce plat ?"
        text={`« ${removing?.title || ''} » disparaît pour de bon, avec ses j’aime et ses commentaires, et ne compte plus dans la saison.`}
      />
    </div>
  )
}
