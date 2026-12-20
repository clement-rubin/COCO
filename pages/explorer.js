import { useCallback, useEffect, useRef, useState } from 'react'
import Head from 'next/head'
import { useRouter } from 'next/router'
import { useAuth } from '../components/AuthContext'
import {
  Band, Empty, ErrorNote, GridPhoto, Icon, Loading, Produce, SectionTitle, Segmented, openAssistant, plural, useSeason
} from '../components/ui'
import { PRODUCE, produceFilter } from '../lib/produce'
import { supabase } from '../lib/supabase'
import { logError, logUserInteraction } from '../utils/logger'

const PAGE_SIZE = 18
const FIELDS = 'id,title,description,category,author,user_id,difficulty,likes_count,created_at,image,ingredients'
const SORTS = { newest: 'created_at', popular: 'likes_count' }
const formatCount = (n) => new Intl.NumberFormat('fr-FR').format(n || 0)
const categoryLabel = (value) => (value === 'Photo partagée' ? 'Photos' : value)

// Nettoie la saisie avant de l'utiliser dans un filtre PostgREST `or(...)`
const sanitizeSearch = (value) => value.replace(/[%,()*\\"]/g, ' ').trim()

export default function Explorer() {
  const router = useRouter()
  const { user } = useAuth()
  const season = useSeason()
  const inputRef = useRef(null)

  const produce = PRODUCE[router.query.produit] ? router.query.produit : null
  const [input, setInput] = useState('')
  const [term, setTerm] = useState('')
  const [category, setCategory] = useState(null)
  const [seasonal, setSeasonal] = useState(false)
  const [difficulty, setDifficulty] = useState(null)
  const [sort, setSort] = useState('newest')

  const [facets, setFacets] = useState({ categories: [], difficulties: [] })
  const [counts, setCounts] = useState(null)
  const [loved, setLoved] = useState([])
  const [result, setResult] = useState({ recipes: null, total: 0, page: 0 })
  const [fetching, setFetching] = useState(false)
  const [error, setError] = useState(false)
  const requestId = useRef(0)

  // Recherche différée : pas de requête à chaque frappe
  useEffect(() => {
    const timer = setTimeout(() => setTerm(sanitizeSearch(input)), 300)
    return () => clearTimeout(timer)
  }, [input])

  useEffect(() => {
    if (router.isReady && 'recherche' in router.query) inputRef.current?.focus()
  }, [router.isReady, router.query])

  useEffect(() => {
    let alive = true
    Promise.all([
      supabase.from('recipes').select('category,difficulty').order('created_at', { ascending: false }).limit(1000),
      supabase.from('recipes').select('id', { count: 'exact', head: true }),
      supabase.from('profiles').select('id', { count: 'exact', head: true }),
      supabase.from('recipes').select(FIELDS).gt('likes_count', 0)
        .order('likes_count', { ascending: false }).order('created_at', { ascending: false }).limit(3)
    ]).then(([rows, recipes, cooks, top]) => {
      if (!alive) return
      const tally = (key) => {
        const seen = {}
        for (const row of rows.data || []) {
          const value = row[key]?.trim()
          if (value) seen[value] = (seen[value] || 0) + 1
        }
        return Object.entries(seen).sort((a, b) => b[1] - a[1]).map(([value]) => value)
      }
      setFacets({ categories: tally('category'), difficulties: tally('difficulty') })
      if (!recipes.error && !cooks.error) setCounts({ recipes: recipes.count, cooks: cooks.count })
      setLoved(top.data || [])
    }).catch(() => {})
    return () => { alive = false }
  }, [])

  const filterKey = season.produce.join()
  const fetchPage = useCallback(async (page) => {
    const id = ++requestId.current
    setFetching(true)
    setError(false)
    let query = supabase.from('recipes').select(FIELDS, { count: 'exact' })
      .order(SORTS[sort], { ascending: false })
      .order('id')
      .range(page * PAGE_SIZE, (page + 1) * PAGE_SIZE - 1)
    if (category) query = query.eq('category', category)
    if (difficulty) query = query.eq('difficulty', difficulty)
    if (term) query = query.or(`title.ilike.%${term}%,author.ilike.%${term}%`)
    if (produce) query = query.or(produceFilter([produce]))
    else if (seasonal) query = query.or(produceFilter(filterKey.split(',')))

    const { data, count, error: failure } = await query
    if (id !== requestId.current) return // une requête plus récente a pris le relais
    if (failure) {
      logError('Explorer', failure)
      setError(true)
    } else {
      setResult(prev => ({ recipes: page === 0 ? data : [...(prev.recipes || []), ...data], total: count || 0, page }))
    }
    setFetching(false)
  }, [category, difficulty, term, sort, produce, seasonal, filterKey])

  useEffect(() => { if (router.isReady) fetchPage(0) }, [fetchPage, router.isReady])

  useEffect(() => {
    if (term) logUserInteraction('SEARCH_RECIPES', 'explorer-search', { searchTerm: term, userId: user?.id })
  }, [term, user?.id])

  const clearProduce = () => router.replace('/explorer', undefined, { shallow: true, scroll: false })
  const reset = () => {
    setInput(''); setTerm(''); setCategory(null); setSeasonal(false); setDifficulty(null)
    if (produce) clearProduce()
  }
  const pickCategory = (value) => {
    setCategory(value)
    setSeasonal(false)
    if (produce) clearProduce()
  }

  const filtered = !!(term || category || seasonal || difficulty || produce)
  const { recipes, total } = result
  const everything = !category && !seasonal && !produce
  const heading = produce ? `Avec ${PRODUCE[produce].de}` : seasonal ? `Plats ${season.de}` : category ? categoryLabel(category) : term ? 'Résultats' : 'Tous les plats'

  return (
    <div className="c-page">
      <Head>
        <title>Explorer · COCO</title>
        <meta name="description" content="Tous les plats publiés sur COCO : cherche par nom, par personne ou par produit de saison." />
      </Head>

      <Band layout="low">
        <div className="c-band__copy" style={{ marginTop: 4 }}>
          <h1 className="c-band__title">Explorer</h1>
          <p className="c-band__sub" style={{ marginTop: 4, minHeight: 20 }}>{counts && `${formatCount(counts.recipes)} plats, ${plural(counts.cooks, 'cuistot')}`}</p>
        </div>
        <label className="c-search" style={{ marginTop: 16 }}>
          <Icon name="search" />
          <span className="sr-only">Rechercher un plat ou une personne</span>
          <input ref={inputRef} className="c-input" type="search" value={input} onChange={(e) => setInput(e.target.value)} placeholder="Un plat, une personne…" enterKeyHint="search" />
        </label>
      </Band>

      <div className="c-chips" role="group" aria-label="Catégorie" style={{ marginTop: 12 }}>
        {produce && (
          <button type="button" className="c-chip c-chip--art" aria-pressed="true" onClick={clearProduce} aria-label={`Retirer le filtre ${PRODUCE[produce].name}`}>
            <Produce id={produce} size={26} />{PRODUCE[produce].name}<Icon name="close" size={16} />
          </button>
        )}
        <button type="button" className="c-chip" aria-pressed={everything} onClick={() => pickCategory(null)}>Toutes</button>
        <button type="button" className="c-chip c-chip--art" aria-pressed={seasonal && !produce} onClick={() => { setCategory(null); setSeasonal(true); if (produce) clearProduce() }}>
          <Produce id={season.week.produce[0]} size={26} />De saison
        </button>
        {facets.categories.map(value => (
          <button key={value} type="button" className="c-chip" aria-pressed={category === value} onClick={() => pickCategory(value)}>{categoryLabel(value)}</button>
        ))}
      </div>
      {facets.difficulties.length > 1 && (
        <div className="c-chips" role="group" aria-label="Difficulté">
          {facets.difficulties.map(value => (
            <button key={value} type="button" className="c-chip" aria-pressed={difficulty === value} onClick={() => setDifficulty(difficulty === value ? null : value)}>{value}</button>
          ))}
        </div>
      )}

      {!filtered && (
        <>
          <button type="button" className="c-card c-assist" onClick={openAssistant}>
            <span><Produce id={season.week.produce[3]} size={40} /></span>
            <span style={{ flex: 1, minWidth: 0 }}>
              <b>Que cuisiner ce soir ?</b>
              <span className="c-muted c-small">Dis à l’assistant ce que tu as dans le frigo</span>
            </span>
            <Icon name="next" />
          </button>

          {loved.length > 0 && (
            <section className="c-section">
              <SectionTitle produce={season.week.produce[1]}>Les plus aimées du cercle</SectionTitle>
              <div className="c-grid" style={{ marginTop: 12 }}>
                {loved.map((recipe, i) => <GridPhoto key={recipe.id} recipe={recipe} by={`${recipe.author} · ${recipe.likes_count} j’aime`} priority={i === 0} />)}
              </div>
            </section>
          )}
        </>
      )}

      <section className="c-section" aria-busy={fetching}>
        <div className="c-head" style={{ flexWrap: 'wrap' }}>
          <h2 className="c-h2">{heading}</h2>
          {recipes && <span className="c-muted c-small" role="status">{plural(total, 'plat').replace(/^\d+/, formatCount)}</span>}
        </div>
        <Segmented
          label="Trier les plats" style={{ marginTop: 12 }} value={sort} onChange={setSort}
          options={[{ value: 'newest', label: 'Plus récentes' }, { value: 'popular', label: 'Plus aimées' }]}
        />

        {error && <ErrorNote style={{ marginTop: 14 }} onRetry={() => fetchPage(recipes ? result.page + 1 : 0)}>Les plats n’ont pas pu se charger.</ErrorNote>}
        {!recipes && !error && <Loading label="On ouvre le garde-manger" />}
        {recipes?.length === 0 && (
          <Empty style={{ marginTop: 14 }} title="Rien dans cette assiette" produce={produce ? [produce] : undefined} action={<button type="button" className="c-btn c-btn--tint" onClick={reset}>Tout afficher</button>}>
            {produce ? `Personne n’a encore cuisiné ${PRODUCE[produce].de}. La place est libre.` : 'Essaie un autre mot ou retire un filtre.'}
          </Empty>
        )}
        {recipes?.length > 0 && (
          <div className="c-grid" style={{ marginTop: 14 }}>{recipes.map(recipe => <GridPhoto key={recipe.id} recipe={recipe} by={recipe.author} />)}</div>
        )}
        {recipes && recipes.length < total && !error && (
          <button type="button" className="c-btn c-btn--plain c-btn--block" style={{ marginTop: 18 }} disabled={fetching} onClick={() => fetchPage(result.page + 1)}>{fetching ? 'Un instant…' : 'Voir plus'}</button>
        )}
      </section>
    </div>
  )
}
