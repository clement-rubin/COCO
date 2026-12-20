import { useCallback, useEffect, useRef, useState } from 'react'
import Head from 'next/head'
import Link from 'next/link'
import { useRouter } from 'next/router'
import { useAuth } from '../../components/AuthContext'
import { Stepper } from '../../components/DishForm'
import {
  Avatar, BackButton, ConfirmSheet, DishPhoto, Empty, ErrorNote, GridPhoto, Icon, Loading, Produce, SectionTitle,
  Sheet, openAssistant, plural, produceHref, refreshSeason, timeAgo, toast
} from '../../components/ui'
import { PRODUCE, produceFilter, toList } from '../../lib/produce'
import { getDishInfo } from '../../lib/season'
import { supabase } from '../../lib/supabase'
import { authFetch } from '../../utils/authFetch'
import { getRecipeLikesStats, toggleRecipeLike } from '../../utils/likesUtils'
import { logError, logUserInteraction } from '../../utils/logger'

const MAX_COMMENT = 500
const FRACTIONS = { '½': 0.5, '¼': 0.25, '¾': 0.75 }

const ingredientText = (item) => (typeof item === 'string'
  ? item
  : [item?.quantity, item?.unit, item?.name || item?.ingredient].filter(Boolean).join(' ')).trim()
const stepText = (item) => String(typeof item === 'string' ? item : item?.instruction || item?.text || item?.description || '').trim()

/** « 400 g de farine » × 1,5 → « 600 g de farine ». Sans quantité en tête, le texte reste tel quel. */
function scale(text, ratio) {
  if (ratio === 1) return text
  const match = text.match(/^(\d+)\s*\/\s*(\d+)|^(\d+(?:[.,]\d+)?)|^([½¼¾])/)
  if (!match || text[match[0].length] === '%') return text
  const value = match[1] ? match[1] / match[2] : match[3] ? parseFloat(match[3].replace(',', '.')) : FRACTIONS[match[4]]
  if (!Number.isFinite(value)) return text
  const scaled = value * ratio
  const rounded = scaled >= 20 ? Math.round(scaled) : Math.round(scaled * 4) / 4 || 0.25
  return rounded.toLocaleString('fr-FR', { maximumFractionDigits: 2 }) + text.slice(match[0].length)
}

/** Nombre d'ingrédients et de personnes : la recette détaillée. */
function Ingredients({ items, base }) {
  const [servings, setServings] = useState(base || 4)
  return (
    <section className="c-card" style={{ marginTop: 14, padding: '14px 16px 6px' }}>
      <div className="c-head">
        <h2 className="c-h2">Ingrédients</h2>
        {base > 0 && <Stepper value={servings} onChange={setServings} />}
      </div>
      <ul style={{ marginTop: 10 }}>
        {items.map((item, i) => (
          <li key={i} className="c-ing">
            <label className="c-check"><input type="checkbox" /><span>{scale(item, base ? servings / base : 1)}</span></label>
          </li>
        ))}
      </ul>
    </section>
  )
}

function Comments({ recipe, user, inputRef, draft, setDraft }) {
  const [comments, setComments] = useState(null)
  const [failed, setFailed] = useState(false)
  const [sending, setSending] = useState(false)
  const [editing, setEditing] = useState(null)
  const [removing, setRemoving] = useState(null)

  const load = useCallback(async () => {
    setFailed(false)
    try {
      const response = await fetch(`/api/comments?recipe_id=${recipe.id}`)
      if (!response.ok) throw new Error(`HTTP ${response.status}`)
      const data = await response.json()
      setComments(Array.isArray(data) ? data : data?.comments || [])
    } catch (error) {
      logError('Commentaires', error, { recipeId: recipe.id })
      setFailed(true)
    }
  }, [recipe.id])

  useEffect(() => { load() }, [load])

  useEffect(() => {
    if (comments && window.location.hash === '#comments') document.getElementById('comments')?.scrollIntoView({ block: 'start' })
  }, [comments !== null])

  const call = async (url, method, body) => {
    const response = await authFetch(url, { method, headers: { 'Content-Type': 'application/json' }, ...(body ? { body: JSON.stringify(body) } : {}) })
    if (!response.ok) throw new Error(`HTTP ${response.status}`)
    return response.json().catch(() => null)
  }

  const send = async (event) => {
    event.preventDefault()
    const content = draft.trim()
    if (!content || sending) return
    setSending(true)
    try {
      const created = await call('/api/comments', 'POST', { recipe_id: recipe.id, user_id: user.id, content })
      setComments(prev => [created, ...(prev || [])])
      setDraft('')
      logUserInteraction('COMMENT_ADDED', 'recipe-detail', { recipeId: recipe.id })
    } catch (error) {
      logError('Envoi du commentaire', error, { recipeId: recipe.id })
      toast('Le commentaire n’est pas parti. Réessaie.')
    } finally {
      setSending(false)
    }
  }

  const save = async (event) => {
    event.preventDefault()
    const content = editing.content.trim()
    if (!content) return
    try {
      const updated = await call('/api/comments', 'PUT', { id: editing.id, user_id: user.id, content })
      setComments(prev => prev.map(c => (c.id === editing.id ? { ...c, ...updated, content } : c)))
      setEditing(null)
      toast('Commentaire modifié')
    } catch (error) {
      logError('Modification du commentaire', error)
      toast('La modification n’est pas passée. Réessaie.')
    }
  }

  const remove = async () => {
    const id = removing
    setRemoving(null)
    try {
      await call(`/api/comments?id=${id}&user_id=${user.id}`, 'DELETE')
      setComments(prev => prev.filter(c => c.id !== id))
      toast('Commentaire supprimé')
    } catch (error) {
      logError('Suppression du commentaire', error)
      toast('La suppression n’est pas passée. Réessaie.')
    }
  }

  const mine = recipe.user_id === user?.id
  return (
    <section className="c-card c-pad" id="comments" style={{ marginTop: 14, scrollMarginTop: 16 }}>
      <h2 className="c-h2">Commentaires{comments?.length ? ` · ${comments.length}` : ''}</h2>

      {user ? (
        <form onSubmit={send} style={{ display: 'flex', alignItems: 'flex-end', gap: 8, marginTop: 12 }}>
          <label style={{ flex: 1, minWidth: 0 }}>
            <span className="sr-only">Ton commentaire</span>
            <textarea ref={inputRef} className="c-input" rows={1} maxLength={MAX_COMMENT} value={draft} onChange={(e) => setDraft(e.target.value)} placeholder={mine ? 'Une précision, une astuce…' : `Un mot pour ${recipe.author}…`} />
          </label>
          <button type="submit" className="c-btn" style={{ width: 52, height: 52, padding: 0, flexShrink: 0 }} disabled={sending || !draft.trim()} aria-label="Envoyer le commentaire"><Icon name="share" /></button>
        </form>
      ) : (
        <Link className="c-btn c-btn--tint c-btn--sm" style={{ marginTop: 12 }} href={`/login?redirect=${encodeURIComponent(`/recipe/${recipe.id}`)}`}>Se connecter pour commenter</Link>
      )}

      {failed && <ErrorNote style={{ marginTop: 12 }} onRetry={load}>Les commentaires n’ont pas pu se charger.</ErrorNote>}
      {!comments && !failed && <div className="c-skel" style={{ height: 44, marginTop: 14 }} />}
      {comments?.length === 0 && (
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginTop: 14 }}>
          <Produce id={getDishInfo(recipe).produce[0] || 'clementine'} size={40} style={{ flexShrink: 0 }} />
          <p className="c-muted" style={{ fontSize: 15 }}>Aucun commentaire pour l’instant. {mine ? 'Le premier arrivera bientôt.' : 'Un mot fait toujours plaisir.'}</p>
        </div>
      )}

      {comments?.map(comment => {
        const own = comment.user_id === user?.id
        const name = own ? 'Toi' : comment.author_name || 'Utilisateur'
        return (
          <article key={comment.id} className="c-comment">
            <Avatar name={comment.author_name || 'U'} userId={comment.user_id} me={own} />
            <div style={{ flex: 1, minWidth: 0 }}>
              <p style={{ fontSize: 14 }}><b>{name}</b> <span className="c-muted">· {timeAgo(comment.created_at)}</span></p>
              {editing?.id === comment.id ? (
                <form onSubmit={save} style={{ marginTop: 6 }}>
                  <textarea className="c-input" rows={3} maxLength={MAX_COMMENT} autoFocus aria-label="Modifier ton commentaire" value={editing.content} onChange={(e) => setEditing({ ...editing, content: e.target.value })} />
                  <div style={{ display: 'flex', gap: 8, marginTop: 8 }}>
                    <button type="submit" className="c-btn c-btn--sm" disabled={!editing.content.trim()}>Enregistrer</button>
                    <button type="button" className="c-btn c-btn--plain c-btn--sm" onClick={() => setEditing(null)}>Annuler</button>
                  </div>
                </form>
              ) : (
                <>
                  <p className="c-comment__text">{comment.content}</p>
                  {own && (
                    <div style={{ display: 'flex', gap: 16 }}>
                      <button type="button" className="c-link" onClick={() => setEditing({ id: comment.id, content: comment.content })}>Modifier</button>
                      <button type="button" className="c-link" style={{ color: 'var(--danger)' }} onClick={() => setRemoving(comment.id)}>Supprimer</button>
                    </div>
                  )}
                </>
              )}
            </div>
          </article>
        )
      })}

      <ConfirmSheet open={!!removing} onClose={() => setRemoving(null)} onConfirm={remove} title="Supprimer ce commentaire ?" text="Il disparaîtra pour tout le monde." />
    </section>
  )
}

function Related({ recipe, produce }) {
  const [others, setOthers] = useState([])
  useEffect(() => {
    let alive = true
    supabase.from('recipes').select('id, title, image, ingredients, created_at').neq('id', recipe.id)
      .or(produceFilter([produce])).order('created_at', { ascending: false }).limit(3)
      .then(({ data }) => { if (alive) setOthers(data || []) })
    return () => { alive = false }
  }, [recipe.id, produce])
  if (others.length === 0) return null
  return (
    <section style={{ marginTop: 24 }}>
      <SectionTitle produce={produce} action={<Link className="c-link" href={produceHref(produce)}>Tout voir</Link>}>Aussi avec {PRODUCE[produce].de}</SectionTitle>
      <div className="c-grid" style={{ marginTop: 12 }}>{others.map(other => <GridPhoto key={other.id} recipe={other} />)}</div>
    </section>
  )
}

export default function RecipeDetail() {
  const router = useRouter()
  const { id } = router.query
  const { user } = useAuth()
  const [recipe, setRecipe] = useState(null)
  const [state, setState] = useState('loading')
  const [likes, setLikes] = useState({ count: null, mine: false, busy: false })
  const [authorDishes, setAuthorDishes] = useState(null)
  const [menu, setMenu] = useState(false)
  const [confirm, setConfirm] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const [draft, setDraft] = useState('')
  const commentRef = useRef(null)

  const load = useCallback(async () => {
    setState('loading')
    try {
      const response = await fetch(`/api/recipes/${id}`)
      if (response.status === 404 || response.status === 400) return setState('missing')
      if (!response.ok) throw new Error(`HTTP ${response.status}`)
      setRecipe(await response.json())
      return setState('ready')
    } catch (error) {
      logError('Chargement du plat', error, { recipeId: id })
      return setState('error')
    }
  }, [id])

  useEffect(() => { if (id) load() }, [id, load])

  useEffect(() => {
    if (!id) return
    // En cas d'échec le compteur reste inconnu : on n'affiche pas un faux zéro
    getRecipeLikesStats(id, user?.id).then(stats => {
      setLikes({ count: stats.success ? stats.likes_count : null, mine: stats.user_has_liked, busy: false })
    })
  }, [id, user?.id])

  useEffect(() => {
    if (!recipe?.user_id) return
    supabase.from('recipes').select('id', { count: 'exact', head: true }).eq('user_id', recipe.user_id)
      .then(({ count }) => setAuthorDishes(count))
  }, [recipe?.user_id])

  const toLogin = () => router.push(`/login?redirect=${encodeURIComponent(`/recipe/${id}`)}`)

  const toggleLike = async () => {
    if (!user) return toLogin()
    if (likes.busy) return undefined
    const before = likes
    setLikes({ count: Math.max(0, likes.count + (likes.mine ? -1 : 1)), mine: !likes.mine, busy: true })
    try {
      const result = await toggleRecipeLike(id, user.id, before.mine)
      if (!result.success) throw new Error(result.error || 'like refusé')
      setLikes({ count: result.stats?.likes_count ?? before.count + (before.mine ? -1 : 1), mine: result.stats?.user_has_liked ?? !before.mine, busy: false })
    } catch (error) {
      logError('Like', error, { recipeId: id })
      setLikes(before)
      toast('Le j’aime n’est pas passé. Réessaie.')
    }
    return undefined
  }

  const share = async () => {
    setMenu(false)
    const url = `${window.location.origin}/recipe/${id}`
    try {
      if (navigator.share) await navigator.share({ title: recipe.title, url })
      else { await navigator.clipboard.writeText(url); toast('Lien copié') }
    } catch (error) {
      if (error?.name !== 'AbortError') toast('Le partage n’a pas fonctionné')
    }
  }

  const comment = (text) => {
    if (!user) return toLogin()
    if (text && !draft) setDraft(text)
    commentRef.current?.focus()
    return undefined
  }

  const remove = async () => {
    setDeleting(true)
    try {
      const response = await authFetch(`/api/recipes?id=${id}&user_id=${user.id}`, { method: 'DELETE' })
      if (!response.ok) throw new Error(`HTTP ${response.status}`)
      refreshSeason()
      toast('Plat supprimé')
      router.replace('/mes-recettes')
    } catch (error) {
      logError('Suppression du plat', error, { recipeId: id })
      toast('La suppression n’est pas passée. Réessaie.')
      setDeleting(false)
      setConfirm(false)
    }
  }

  if (state !== 'ready') {
    return (
      <div className="c-page">
        <Head><title>Plat · COCO</title></Head>
        {state === 'loading' ? <><div className="c-skel" style={{ height: 340, borderRadius: 0 }} /><Loading label="On met la table" /></> : (
          <div style={{ padding: 16 }}>
            <BackButton className="c-iconbtn" />
            {state === 'error'
              ? <ErrorNote style={{ marginTop: 16 }} onRetry={load}>Ce plat n’a pas pu se charger.</ErrorNote>
              : <Empty style={{ marginTop: 16 }} title="Ce plat n’existe plus" action={<Link className="c-btn" href="/explorer">Explorer les plats</Link>}>Il a peut-être été supprimé par la personne qui l’avait publié.</Empty>}
          </div>
        )}
      </div>
    )
  }

  const info = getDishInfo(recipe)
  const mine = !!user && recipe.user_id === user.id
  const quick = recipe.form_mode === 'quick'
  const ingredients = quick ? [] : toList(recipe.ingredients).map(ingredientText).filter(Boolean)
  const steps = toList(recipe.instructions).map(stepText).filter(Boolean)
  const detailed = ingredients.length > 0 || steps.length > 0
  const facts = quick ? [] : [[recipe.prepTime, 'préparation'], [recipe.cookTime, 'cuisson'], [detailed && recipe.difficulty, 'difficulté']].filter(([value]) => value)
  const earned = [info.seasonal && 'plat de saison', info.challenge && 'défi de la semaine'].filter(Boolean).join(' et ')
  const date = new Date(recipe.created_at).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', ...(new Date(recipe.created_at).getFullYear() !== new Date().getFullYear() ? { year: 'numeric' } : {}) })

  return (
    <div className="c-page">
      <Head>
        <title>{`${recipe.title} · COCO`}</title>
        <meta name="description" content={recipe.description || `${recipe.title}, un plat de ${recipe.author} sur COCO.`} />
      </Head>

      <div className="c-hero">
        <div className="c-hero__bar">
          <BackButton className="c-iconbtn c-iconbtn--photo" />
          {mine
            ? <button type="button" className="c-iconbtn c-iconbtn--photo" aria-label="Options de ton plat" aria-haspopup="dialog" onClick={() => setMenu(true)}><Icon name="more" /></button>
            : <button type="button" className="c-iconbtn c-iconbtn--photo" aria-label="Partager" onClick={share}><Icon name="link" /></button>}
        </div>
        <DishPhoto recipe={recipe} sizes="(min-width: 640px) 640px, 100vw" priority artSize={140} />
      </div>

      <div className="c-recipe">
        {info.produce[0] && <span className="c-sticker"><Produce id={info.produce[0]} size={46} /></span>}
        <div className="c-chips c-chips--wrap" style={{ gap: 6, paddingRight: 80 }}>
          {info.produce.map(p => <Link key={p} href={produceHref(p)} className="c-tag c-tag--art"><Produce id={p} size={22} />{PRODUCE[p].name}</Link>)}
          <span className="c-tag">{quick ? 'Photo partagée' : recipe.category || 'Recette'}</span>
        </div>
        <h1 className="c-recipe__title">{recipe.title}</h1>

        <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginTop: 14 }}>
          <Avatar name={recipe.author} userId={recipe.user_id} me={mine} size={40} />
          <div style={{ flex: 1, minWidth: 0 }}>
            <p style={{ fontSize: 15, fontWeight: 700, overflowWrap: 'anywhere' }}>{mine ? 'Toi' : recipe.author}</p>
            <p className="c-muted c-small">{date}{authorDishes ? ` · ${plural(authorDishes, 'plat')}` : ''}</p>
          </div>
          {!mine && recipe.user_id && <Link href={`/profile/${recipe.user_id}`} className="c-btn c-btn--plain c-btn--sm">Voir le profil</Link>}
        </div>

        <div style={{ display: 'flex', gap: 8, marginTop: 16 }}>
          <button type="button" className="c-bigact" aria-pressed={likes.mine} onClick={toggleLike}><Icon name="heart" />{likes.count > 0 ? `J’aime · ${likes.count}` : 'J’aime'}</button>
          <button type="button" className="c-bigact" onClick={() => comment()}><Icon name="comment" />Commenter</button>
        </div>
        {likes.count === 0 && <p className="c-muted c-small" style={{ marginTop: 10 }}>{mine ? 'Pas encore de j’aime. Ton cercle va passer à table.' : 'Personne n’a encore aimé ce plat. Sois le premier.'}</p>}

        {recipe.description && <p className="c-text" style={{ marginTop: 16, overflowWrap: 'anywhere', whiteSpace: 'pre-line' }}>{recipe.description}</p>}

        {info.seasonal && (
          <section className="c-earned">
            {info.produce.concat(info.produce).slice(0, 2).map((p, i) => <Produce key={i} id={p} size={i ? 46 : 70} className="c-deco" style={i ? { right: 62, bottom: -8, transform: 'rotate(-10deg)' } : { right: -6, top: -6 }} />)}
            <b>Plat de saison</b>
            {info.bonus > 0 ? `Il ${mine ? 't’a rapporté' : 'a rapporté'} ${info.xp} XP${mine ? '' : ` à ${recipe.author}`} : ${earned}.` : `Cuisiné avec ${PRODUCE[info.produce[0]].de}, en pleine saison.`}
          </section>
        )}

        {facts.length > 0 && <section className="c-card c-facts" aria-label="En bref">{facts.map(([value, label]) => <div key={label}><b>{value}</b><span>{label}</span></div>)}</section>}

        {ingredients.length > 0 && <Ingredients key={recipe.id} items={ingredients} base={parseInt(recipe.servings, 10) || 0} />}

        {steps.length > 0 && (
          <section className="c-card c-pad" style={{ marginTop: 14 }}>
            <h2 className="c-h2">Étapes</h2>
            <ol className="c-steps">{steps.map((step, i) => <li key={i}><p>{step}</p></li>)}</ol>
            <button type="button" className="c-btn c-btn--tint c-btn--sm" style={{ marginTop: 18 }} onClick={openAssistant}><Icon name="bulb" size={18} />Une question sur la recette ?</button>
          </section>
        )}

        {!detailed && (
          <section className="c-card c-pad" style={{ marginTop: 14 }}>
            <h2 className="c-h2">La recette</h2>
            <p className="c-text" style={{ marginTop: 8 }}>{mine ? 'Tu as partagé ce plat en photo. Ajoute les ingrédients et les étapes pour que ton cercle puisse le refaire.' : `${recipe.author} a partagé ce plat en photo, sans ingrédients ni étapes.`}</p>
            {mine
              ? <Link className="c-btn c-btn--tint c-btn--sm" style={{ marginTop: 12 }} href={`/edit-recipe/${recipe.id}`}><Icon name="edit" size={18} />Compléter la recette</Link>
              : <button type="button" className="c-btn c-btn--tint c-btn--sm" style={{ marginTop: 12 }} onClick={() => comment('Tu nous donnes la recette ?')}><Icon name="comment" size={18} />Demander la recette</button>}
          </section>
        )}

        <Comments key={`c-${recipe.id}`} recipe={recipe} user={user} inputRef={commentRef} draft={draft} setDraft={setDraft} />
        {info.produce[0] && <Related recipe={recipe} produce={info.produce[0]} />}
      </div>

      <Sheet open={menu} onClose={() => setMenu(false)} title="Ton plat">
        <div className="c-menu">
          <Link href={`/edit-recipe/${recipe.id}`}><Icon name="edit" />Modifier</Link>
          <button type="button" onClick={share}><Icon name="link" />Partager</button>
          <button type="button" className="c-menu__danger" onClick={() => { setMenu(false); setConfirm(true) }}><Icon name="trash" />Supprimer</button>
        </div>
      </Sheet>
      <ConfirmSheet open={confirm} onClose={() => setConfirm(false)} onConfirm={remove} busy={deleting} title="Supprimer ce plat ?" text="La photo, les j’aime et les commentaires disparaissent pour de bon, et le plat ne compte plus dans la saison." />
    </div>
  )
}
