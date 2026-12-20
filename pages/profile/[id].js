import { useCallback, useEffect, useState } from 'react'
import Head from 'next/head'
import Link from 'next/link'
import { useRouter } from 'next/router'
import { useAuth } from '../../components/AuthContext'
import { Avatar, BackButton, Band, Empty, ErrorNote, GridPhoto, Loading, plural, useSeasonData } from '../../components/ui'
import { supabase } from '../../lib/supabase'
import { logError } from '../../utils/logger'

const PAGE_SIZE = 18

export default function PublicProfile() {
  const router = useRouter()
  const { id } = router.query
  const { user } = useAuth()
  const { data: season } = useSeasonData()
  const [person, setPerson] = useState(null)
  const [dishes, setDishes] = useState([])
  const [state, setState] = useState('loading')
  const [more, setMore] = useState(false)

  const fetchDishes = useCallback((from) => supabase.from('recipes')
    .select('id, title, image, ingredients, description, created_at', { count: 'exact' })
    .eq('user_id', id).order('created_at', { ascending: false }).range(from, from + PAGE_SIZE - 1), [id])

  const load = useCallback(async () => {
    setState('loading')
    try {
      const [profile, stats, recipes, liked] = await Promise.all([
        supabase.from('profiles').select('display_name, bio, avatar_url, created_at').eq('user_id', id).maybeSingle(),
        fetch(`/api/user-stats?user_id=${encodeURIComponent(id)}`).then(r => (r.ok ? r.json() : null)).catch(() => null),
        fetchDishes(0),
        supabase.from('recipes').select('likes_count').eq('user_id', id).gt('likes_count', 0)
      ])
      if (profile.error) throw profile.error
      if (recipes.error) throw recipes.error
      if (!profile.data && !recipes.count) return setState('missing')
      setPerson({
        name: profile.data?.display_name || 'Utilisateur',
        bio: profile.data?.bio,
        avatar: profile.data?.avatar_url,
        since: profile.data?.created_at,
        friends: stats?.friendsCount,
        total: recipes.count,
        likes: (liked.data || []).reduce((sum, r) => sum + r.likes_count, 0)
      })
      setDishes(recipes.data)
      return setState('ready')
    } catch (error) {
      logError('Profil public', error, { userId: id })
      return setState('error')
    }
  }, [id, fetchDishes])

  useEffect(() => { if (id) load() }, [id, load])

  const showMore = async () => {
    setMore(true)
    const { data } = await fetchDishes(dishes.length)
    if (data) setDishes(prev => [...prev, ...data.filter(d => !prev.some(p => p.id === d.id))])
    setMore(false)
  }

  const rank = (season?.ranking.findIndex(r => r.user_id === id) ?? -1) + 1
  const seasonCount = season?.ranking[rank - 1]?.count

  return (
    <div className="c-page">
      <Head><title>{person ? `${person.name} · COCO` : 'Profil · COCO'}</title></Head>
      <Band layout="page" style={{ minHeight: 150, boxSizing: 'border-box' }}>
        <div className="c-band__bar"><BackButton fallback="/explorer" /></div>
      </Band>

      {state === 'loading' && <Loading />}
      {state === 'error' && <ErrorNote style={{ margin: 16 }} onRetry={load}>Ce profil n’a pas pu se charger.</ErrorNote>}
      {state === 'missing' && <Empty style={{ margin: 16 }} title="Ce profil n’existe pas" action={<Link className="c-btn" href="/explorer">Explorer les plats</Link>}>Le lien est peut-être incomplet.</Empty>}

      {state === 'ready' && (
        <>
          <section className="c-who">
            <Avatar name={person.name} src={person.avatar} userId={id} me={id === user?.id} size={96} />
            <h1>{person.name}</h1>
            {person.since && <p className="c-muted" style={{ marginTop: 2, fontSize: 15 }}>Sur COCO depuis {new Date(person.since).toLocaleDateString('fr-FR', { month: 'long', year: 'numeric' })}</p>}
            {person.bio && <p className="c-text" style={{ maxWidth: '44ch', margin: '8px auto 0', overflowWrap: 'anywhere' }}>{person.bio}</p>}
          </section>

          <div className="c-card c-stats">
            <div><b>{person.total}</b><span>{person.total > 1 ? 'plats' : 'plat'}</span></div>
            {person.friends > 0 && <div><b>{person.friends}</b><span>{person.friends > 1 ? 'amis' : 'ami'}</span></div>}
            <div><b>{person.likes}</b><span>j’aime reçus</span></div>
          </div>
          {rank > 0 && (
            <Link href="/progression#classement" className="c-note" style={{ display: 'block', margin: '14px 16px 0' }}>
              {rank === 1 ? '1er' : `${rank}e`} du classement de la saison avec {plural(seasonCount, 'plat')}
            </Link>
          )}

          <section className="c-section">
            <h2 className="c-h2">Ses plats</h2>
            {dishes.length === 0
              ? <Empty style={{ marginTop: 12 }} title="Pas encore de plat">Ils s’afficheront ici dès la première publication.</Empty>
              : <div className="c-grid" style={{ marginTop: 12 }}>{dishes.map(d => <GridPhoto key={d.id} recipe={d} />)}</div>}
            {dishes.length < person.total && dishes.length > 0 && (
              <button type="button" className="c-btn c-btn--plain c-btn--block" style={{ marginTop: 18 }} disabled={more} onClick={showMore}>{more ? 'Un instant…' : 'Voir plus'}</button>
            )}
          </section>
        </>
      )}
    </div>
  )
}
