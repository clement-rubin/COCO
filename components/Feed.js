import { Fragment, useCallback, useEffect, useRef, useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/router'
import { supabase } from '../lib/supabase'
import { getDishInfo } from '../lib/season'
import { getMultipleRecipesEngagementStats, toggleRecipeLike } from '../utils/likesUtils'
import { logError, logUserInteraction } from '../utils/logger'
import { Avatar, DishPhoto, Empty, ErrorNote, Icon, Produce, SeasonBadge, XpPill, timeAgo, toast } from './ui'

const PAGE_SIZE = 12
const COLUMNS = 'id, title, description, image, ingredients, category, author, user_id, created_at, likes_count'

async function fetchPage(userId, before) {
  let query = supabase.from('recipes').select(COLUMNS).order('created_at', { ascending: false }).limit(PAGE_SIZE)
  if (before) query = query.lt('created_at', before)
  const { data, error } = await query
  if (error) throw error
  if (data.length === 0) return []
  const stats = await getMultipleRecipesEngagementStats(data.map(r => r.id), userId)
  return data.map(recipe => {
    const engagement = stats?.data?.[recipe.id]
    return {
      ...recipe,
      likes: engagement?.likes_count ?? recipe.likes_count ?? 0,
      comments: engagement?.comments_count ?? 0,
      liked: !!engagement?.user_has_liked
    }
  })
}

function Post({ recipe, user, onLike, featured, priority }) {
  const info = getDishInfo(recipe)
  const mine = recipe.user_id === user.id
  const href = `/recipe/${recipe.id}`
  const sticker = info.produce[1] || info.produce[0]
  return (
    <article className="c-card c-post">
      <Link className="c-post__photo" href={href} aria-label={`Ouvrir ${recipe.title}`} tabIndex={-1}>
        <DishPhoto recipe={recipe} sizes="(min-width: 640px) 608px, 100vw" priority={priority} artSize={120} />
        <SeasonBadge produce={info.produce} style={{ position: 'absolute', top: 12, left: 12 }} />
        {sticker && <span className="c-sticker" style={{ right: 12, bottom: -22 }}><Produce id={sticker} size={40} /></span>}
      </Link>
      <div className="c-post__body">
        <div className="c-post__author">
          <Link href={mine ? '/profil' : `/profile/${recipe.user_id}`}>
            <Avatar name={recipe.author} userId={recipe.user_id} me={mine} size={28} />{mine ? 'Toi' : recipe.author}
          </Link>
          <span>· {timeAgo(recipe.created_at)}</span>
        </div>
        <h3 className="c-post__title"><Link href={href}>{recipe.title}</Link></h3>
        {featured && <p className="c-badge c-badge--tint" style={{ marginTop: 8, paddingLeft: 8 }}><Icon name="trophy" size={16} />Plat de la semaine</p>}
        <div className="c-post__actions">
          <button type="button" className="c-act" aria-pressed={recipe.liked} onClick={() => onLike(recipe)} aria-label={recipe.liked ? `Ne plus aimer ${recipe.title}` : `Aimer ${recipe.title}`}>
            <Icon name="heart" />{recipe.likes > 0 ? recipe.likes : 'J’aime'}
          </button>
          <Link className="c-act" href={`${href}#comments`} aria-label={recipe.comments > 0 ? `${recipe.comments} commentaires` : `Commenter ${recipe.title}`}>
            <Icon name="comment" />{recipe.comments > 0 ? recipe.comments : 'Commenter'}
          </Link>
          <XpPill info={info} />
        </div>
      </div>
    </article>
  )
}

export function FeedSkeleton() {
  return (
    <div className="c-card c-post" aria-hidden="true">
      <div className="c-skel" style={{ height: 268, borderRadius: 0 }} />
      <div style={{ padding: 14 }}>
        <div className="c-skel" style={{ width: '45%', height: 16 }} />
        <div className="c-skel" style={{ width: '80%', height: 20, marginTop: 12 }} />
      </div>
    </div>
  )
}

/** Plats du cercle, du plus récent au plus ancien. `children` s'insère après le premier. */
export default function Feed({ user, dishOfWeekId, children }) {
  const router = useRouter()
  const [recipes, setRecipes] = useState(null)
  const [error, setError] = useState(false)
  const [done, setDone] = useState(false)
  const loadingMore = useRef(false)
  const sentinel = useRef(null)

  const load = useCallback(async () => {
    setError(false)
    try {
      const page = await fetchPage(user.id)
      setRecipes(page)
      setDone(page.length < PAGE_SIZE)
    } catch (err) {
      logError('Feed: premier chargement', err)
      setError(true)
    }
  }, [user.id])

  useEffect(() => { load() }, [load])

  const last = recipes?.[recipes.length - 1]?.created_at
  const loadMore = useCallback(async () => {
    if (loadingMore.current || !last) return
    loadingMore.current = true
    setError(false)
    try {
      const page = await fetchPage(user.id, last)
      setRecipes(prev => {
        const known = new Set(prev.map(r => r.id))
        return [...prev, ...page.filter(r => !known.has(r.id))]
      })
      setDone(page.length < PAGE_SIZE)
    } catch (err) {
      logError('Feed: page suivante', err)
      setError(true)
    } finally {
      loadingMore.current = false
    }
  }, [last, user.id])

  useEffect(() => {
    const node = sentinel.current
    if (!node || done || error) return undefined
    const observer = new IntersectionObserver(entries => {
      if (entries[0].isIntersecting) loadMore()
    }, { rootMargin: '900px' })
    observer.observe(node)
    return () => observer.disconnect()
  }, [loadMore, done, error])

  const patch = (id, changes) => setRecipes(prev => prev.map(r => (r.id === id ? { ...r, ...changes } : r)))

  const onLike = async (recipe) => {
    const before = { liked: recipe.liked, likes: recipe.likes }
    patch(recipe.id, { liked: !recipe.liked, likes: Math.max(0, recipe.likes + (recipe.liked ? -1 : 1)) })
    if (!recipe.liked) navigator.vibrate?.(30)
    try {
      const result = await toggleRecipeLike(recipe.id, user.id, recipe.liked)
      if (!result.success) throw new Error(result.error || 'like refusé')
      patch(recipe.id, {
        likes: result.stats?.likes_count ?? before.likes,
        liked: result.stats?.user_has_liked ?? !before.liked
      })
    } catch (err) {
      logError('Feed: like', err, { recipeId: recipe.id })
      patch(recipe.id, before)
      toast('Le j’aime n’est pas passé. Réessaie.')
    }
    logUserInteraction('TOGGLE_LIKE', 'feed', { recipeId: recipe.id, action: before.liked ? 'unlike' : 'like' })
  }

  if (!recipes) {
    if (error) {
      return <><ErrorNote style={{ margin: '0 16px' }} onRetry={load}>Les plats n’ont pas pu se charger.</ErrorNote>{children}</>
    }
    return <><FeedSkeleton />{children}<FeedSkeleton /></>
  }

  if (recipes.length === 0) {
    return (
      <>
        <Empty
          style={{ margin: '0 16px' }} title="Le cercle attend son premier plat"
          action={<button type="button" className="c-btn" onClick={() => router.push('/share-photo')}><Icon name="camera" size={18} />Publier un plat</button>}
        >
          Une photo et un nom suffisent.
        </Empty>
        {children}
      </>
    )
  }

  return (
    <>
      {recipes.map((recipe, i) => (
        <Fragment key={recipe.id}>
          <Post recipe={recipe} user={user} onLike={onLike} featured={recipe.id === dishOfWeekId} priority={i === 0} />
          {i === 0 && children}
        </Fragment>
      ))}
      {error && <ErrorNote style={{ margin: '0 16px' }} onRetry={loadMore}>La suite n’a pas pu se charger.</ErrorNote>}
      {!done && !error && <div ref={sentinel}><FeedSkeleton /></div>}
      {done && <p className="c-muted c-small" style={{ textAlign: 'center', padding: '12px 16px' }}>Tu as tout vu.</p>}
    </>
  )
}
