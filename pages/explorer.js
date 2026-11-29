import Head from 'next/head'
import { useState, useEffect, useCallback, useRef } from 'react'
import { useRouter } from 'next/router'
import { useAuth } from '../components/AuthContext'
import { logUserInteraction } from '../utils/logger'
import { supabase } from '../lib/supabase'
import { processImageData } from '../utils/imageUtils'
import SwipeNavigation from '../components/SwipeNavigation'
import styles from '../styles/Explorer.module.css'

const PAGE_SIZE = 12
const LIST_FIELDS =
  'id,title,description,category,author,difficulty,prepTime,cookTime,likes_count,created_at,image'
const NEW_WINDOW_MS = 7 * 24 * 60 * 60 * 1000

const SORTS = {
  newest: { label: '🆕 Plus récentes', column: 'created_at' },
  popular: { label: '🔥 Les plus aimées', column: 'likes_count' }
}

const mainRoutes = [
  { path: '/', label: 'Accueil' },
  { path: '/explorer', label: 'Explorer' },
  { path: '/share-photo', label: 'Partager' },
  { path: '/progression', label: 'Progression' }
]

const formatCount = (n) => new Intl.NumberFormat('fr-FR').format(n || 0)

// Les images sont stockées sous plusieurs formats (URL, data URL, base64 brut).
// On ne garde que ce qui donne une vraie image, sinon la carte affiche un pictogramme.
const toImageSrc = (image) => {
  if (!image) return null
  const src = processImageData(image, '')
  return src && (src.startsWith('data:') || src.startsWith('http') || src.startsWith('/')) ? src : null
}

const totalTime = (recipe) => {
  const minutes = (parseInt(recipe.prepTime, 10) || 0) + (parseInt(recipe.cookTime, 10) || 0)
  return minutes > 0 ? `${minutes} min` : null
}

// Nettoie la saisie avant de l'utiliser dans un filtre PostgREST `or(...)`
const sanitizeSearch = (value) => value.replace(/[%,()*\\]/g, ' ').trim()

export default function Explorer() {
  const router = useRouter()
  const { user } = useAuth()

  const [searchInput, setSearchInput] = useState('')
  const [searchTerm, setSearchTerm] = useState('')
  const [activeFilter, setActiveFilter] = useState('Tous')
  const [difficultyFilter, setDifficultyFilter] = useState('Tous')
  const [sortBy, setSortBy] = useState('newest')
  const [showFilters, setShowFilters] = useState(false)
  const [showAdvancedFilters, setShowAdvancedFilters] = useState(false)
  const [viewMode, setViewMode] = useState('grid')

  const [facets, setFacets] = useState({ categories: [], difficulties: [] })
  const [overview, setOverview] = useState(null)
  const [trendingRecipes, setTrendingRecipes] = useState([])

  const [recipes, setRecipes] = useState([])
  const [totalCount, setTotalCount] = useState(0)
  const [page, setPage] = useState(0)
  const [initialLoading, setInitialLoading] = useState(true)
  const [fetching, setFetching] = useState(false)
  const [error, setError] = useState('')
  const requestId = useRef(0)

  // Recherche différée : pas de requête à chaque frappe
  useEffect(() => {
    const t = setTimeout(() => setSearchTerm(sanitizeSearch(searchInput)), 300)
    return () => clearTimeout(t)
  }, [searchInput])

  // Données de cadrage : catégories et difficultés réellement présentes, compteurs, tendances
  useEffect(() => {
    let cancelled = false
    const load = async () => {
      const [facetRows, recipesCount, cooksCount, likesCount, trending] = await Promise.all([
        supabase.from('recipes').select('category,difficulty').limit(5000),
        supabase.from('recipes').select('id', { count: 'exact', head: true }),
        supabase.from('profiles').select('id', { count: 'exact', head: true }),
        supabase.from('recipe_likes').select('id', { count: 'exact', head: true }),
        supabase
          .from('recipes')
          .select(LIST_FIELDS)
          .gt('likes_count', 0)
          .order('likes_count', { ascending: false })
          .limit(3)
      ])
      if (cancelled) return

      if (!facetRows.error) {
        const tally = (key) => {
          const counts = {}
          for (const row of facetRows.data || []) {
            const value = row[key]?.trim()
            if (value) counts[value] = (counts[value] || 0) + 1
          }
          return Object.entries(counts).sort((a, b) => b[1] - a[1]).map(([value]) => value)
        }
        setFacets({ categories: tally('category'), difficulties: tally('difficulty') })
      }
      if (!recipesCount.error && !cooksCount.error && !likesCount.error) {
        setOverview({ recipes: recipesCount.count, cooks: cooksCount.count, likes: likesCount.count })
      }
      if (!trending.error) setTrendingRecipes(trending.data || [])
    }
    load().catch(() => {})
    return () => { cancelled = true }
  }, [])

  const fetchPage = useCallback(async (pageIndex) => {
    const id = ++requestId.current
    setFetching(true)
    setError('')

    let query = supabase
      .from('recipes')
      .select(LIST_FIELDS, { count: 'exact' })
      .order(SORTS[sortBy].column, { ascending: false })
      .order('created_at', { ascending: false })
      .range(pageIndex * PAGE_SIZE, pageIndex * PAGE_SIZE + PAGE_SIZE - 1)

    if (activeFilter !== 'Tous') query = query.eq('category', activeFilter)
    if (difficultyFilter !== 'Tous') query = query.eq('difficulty', difficultyFilter)
    if (searchTerm) query = query.or(`title.ilike.%${searchTerm}%,author.ilike.%${searchTerm}%`)

    const { data, count, error: queryError } = await query
    if (id !== requestId.current) return // une requête plus récente a pris le relais

    if (queryError) {
      setError('Impossible de charger les recettes pour le moment.')
    } else {
      setRecipes((prev) => (pageIndex === 0 ? data || [] : [...prev, ...(data || [])]))
      setTotalCount(count || 0)
      setPage(pageIndex)
    }
    setFetching(false)
    setInitialLoading(false)
  }, [activeFilter, difficultyFilter, searchTerm, sortBy])

  // Nouvelle recherche ou nouveau filtre : on repart de la première page
  useEffect(() => {
    fetchPage(0)
  }, [fetchPage])

  useEffect(() => {
    if (!searchTerm) return
    logUserInteraction('SEARCH_RECIPES', 'explorer-search', { searchTerm, userId: user?.id })
  }, [searchTerm, user?.id])

  const handleRecipeClick = useCallback((recipe) => {
    logUserInteraction('OPEN_RECIPE_FROM_EXPLORER', 'explorer-grid', {
      recipeId: recipe.id,
      recipeName: recipe.title,
      userId: user?.id
    })
    router.push(`/recipe/${recipe.id}`)
  }, [router, user?.id])

  const resetFilters = () => {
    setSearchInput('')
    setSearchTerm('')
    setActiveFilter('Tous')
    setDifficultyFilter('Tous')
    setSortBy('newest')
    setShowAdvancedFilters(false)
  }

  const getDifficultyColor = (difficulty) => {
    switch (difficulty) {
      case 'Facile': return '#047857'
      case 'Moyen': return '#B45309'
      case 'Difficile':
      case 'Expert': return '#B91C1C'
      default: return '#4B5563'
    }
  }

  const hasActiveFilters =
    activeFilter !== 'Tous' || difficultyFilter !== 'Tous' || searchTerm !== ''
  const filterChips = ['Tous', ...facets.categories]
  const hasMore = recipes.length < totalCount

  return (
    <div className={styles.container}>
      <Head>
        <title>Explorer - COCO</title>
        <meta name="description" content="Explorez les recettes partagées par la communauté COCO" />
      </Head>

      <SwipeNavigation routes={mainRoutes} currentPath="/explorer" />

      <header className={styles.mobileHeader}>
        <button
          className={styles.mobileBackBtn}
          onClick={() => router.back()}
          aria-label="Retour"
        >
          <span aria-hidden="true">←</span>
        </button>

        <div className={styles.mobileTitle}>
          <h1>🔍 Explorer</h1>
          <p className={styles.subtitle}>Les recettes de la communauté</p>
        </div>

        <div className={styles.headerActions}>
          <button
            className={`${styles.filterToggle} ${showFilters ? styles.active : ''}`}
            onClick={() => setShowFilters(!showFilters)}
            aria-label="Afficher les filtres"
            aria-pressed={showFilters}
          >
            <span aria-hidden="true">🎛️</span>
          </button>
          <button
            className={`${styles.viewToggle} ${viewMode === 'list' ? styles.active : ''}`}
            onClick={() => setViewMode(viewMode === 'grid' ? 'list' : 'grid')}
            aria-label={viewMode === 'grid' ? 'Afficher en liste' : 'Afficher en grille'}
          >
            <span aria-hidden="true">{viewMode === 'grid' ? '☰' : '⊞'}</span>
          </button>
        </div>
      </header>

      <main className={styles.mobileContent}>
        {overview && (
          <section className={styles.heroSection}>
            <div className={styles.statsBar}>
              <div className={styles.stat}>
                <span className={styles.statIcon} aria-hidden="true">🍽️</span>
                <span className={styles.statNumber}>{formatCount(overview.recipes)}</span>
                <span className={styles.statLabel}>Recettes</span>
              </div>
              <div className={styles.stat}>
                <span className={styles.statIcon} aria-hidden="true">👨‍🍳</span>
                <span className={styles.statNumber}>{formatCount(overview.cooks)}</span>
                <span className={styles.statLabel}>Cuisiniers</span>
              </div>
              <div className={styles.stat}>
                <span className={styles.statIcon} aria-hidden="true">❤️</span>
                <span className={styles.statNumber}>{formatCount(overview.likes)}</span>
                <span className={styles.statLabel}>J’aime</span>
              </div>
            </div>
          </section>
        )}

        <section className={styles.searchSection}>
          <form
            className={styles.searchContainer}
            role="search"
            onSubmit={(e) => {
              e.preventDefault()
              setSearchTerm(sanitizeSearch(searchInput))
            }}
          >
            <div className={styles.searchInputWrapper}>
              <span className={styles.searchIcon} aria-hidden="true">🔍</span>
              <input
                type="search"
                placeholder="Recette ou cuisinier…"
                aria-label="Rechercher une recette ou un cuisinier"
                value={searchInput}
                onChange={(e) => setSearchInput(e.target.value)}
                className={styles.searchInput}
              />
              {searchInput && (
                <button
                  type="button"
                  className={styles.clearSearch}
                  onClick={() => setSearchInput('')}
                  aria-label="Effacer la recherche"
                >
                  ✕
                </button>
              )}
            </div>
          </form>
        </section>

        <section className={`${styles.filtersSection} ${showFilters ? styles.expanded : ''}`}>
          <div className={styles.filtersHeader}>
            <h2>🎯 Filtres & Tri</h2>
            {hasActiveFilters && (
              <button className={styles.resetFiltersBtn} onClick={resetFilters}>
                🔄 Réinitialiser
              </button>
            )}
          </div>

          <div className={styles.mainFilters}>
            {filterChips.map((filter) => (
              <button
                key={filter}
                onClick={() => setActiveFilter(filter)}
                className={`${styles.filterBtn} ${activeFilter === filter ? styles.active : ''}`}
                aria-pressed={activeFilter === filter}
              >
                {filter}
              </button>
            ))}
            <button
              className={styles.moreFiltersBtn}
              onClick={() => setShowAdvancedFilters(!showAdvancedFilters)}
              aria-expanded={showAdvancedFilters}
            >
              {showAdvancedFilters ? '▼ Moins' : '▶ Plus'}
            </button>
          </div>

          {showAdvancedFilters && (
            <div className={styles.advancedFiltersGrid}>
              {facets.difficulties.length > 1 && (
                <div className={styles.filterGroup}>
                  <span className={styles.filterLabel}>
                    <span className={styles.labelIcon} aria-hidden="true">⚡</span>
                    Difficulté
                  </span>
                  <div className={styles.filterOptions}>
                    {['Tous', ...facets.difficulties].map((difficulty) => (
                      <button
                        key={difficulty}
                        onClick={() => setDifficultyFilter(difficulty)}
                        className={`${styles.filterOption} ${difficultyFilter === difficulty ? styles.active : ''}`}
                        aria-pressed={difficultyFilter === difficulty}
                      >
                        {difficulty}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              <div className={styles.filterGroup}>
                <label className={styles.filterLabel} htmlFor="explorer-sort">
                  <span className={styles.labelIcon} aria-hidden="true">📊</span>
                  Trier par
                </label>
                <select
                  id="explorer-sort"
                  value={sortBy}
                  onChange={(e) => setSortBy(e.target.value)}
                  className={styles.sortSelect}
                >
                  {Object.entries(SORTS).map(([value, { label }]) => (
                    <option key={value} value={value}>{label}</option>
                  ))}
                </select>
              </div>
            </div>
          )}
        </section>

        {trendingRecipes.length > 0 && !hasActiveFilters && (
          <section className={styles.trendingSection}>
            <div className={styles.sectionHeader}>
              <h2 className={styles.sectionTitle}>
                <span className={styles.trendingIcon} aria-hidden="true">🔥</span>
                Les plus aimées
              </h2>
            </div>

            <div className={styles.trendingContainer}>
              {trendingRecipes.map((recipe) => {
                const src = toImageSrc(recipe.image)
                return (
                  <button
                    type="button"
                    key={`trending-${recipe.id}`}
                    className={styles.trendingCard}
                    onClick={() => handleRecipeClick(recipe)}
                  >
                    <div className={styles.trendingThumb}>
                      {src
                        ? <img src={src} alt="" loading="lazy" decoding="async" />
                        : <span aria-hidden="true">🍽️</span>}
                    </div>
                    <div className={styles.trendingInfo}>
                      <h3>{recipe.title}</h3>
                      <span className={styles.trendingChef}>par {recipe.author?.trim() || 'Anonyme'}</span>
                    </div>
                    <div className={styles.trendingStats}>
                      <span>❤️ {formatCount(recipe.likes_count)}</span>
                    </div>
                  </button>
                )
              })}
            </div>
          </section>
        )}

        <section className={styles.resultsSection} aria-busy={fetching}>
          <div className={styles.resultsHeader}>
            <div className={styles.resultsInfo}>
              <div className={styles.resultsCount} aria-live="polite">
                {!initialLoading && (
                  <>
                    <span className={styles.countNumber}>{formatCount(totalCount)}</span>
                    <span className={styles.countLabel}>
                      recette{totalCount > 1 ? 's' : ''} trouvée{totalCount > 1 ? 's' : ''}
                    </span>
                  </>
                )}
              </div>

              {hasActiveFilters && (
                <div className={styles.activeFiltersDisplay}>
                  {activeFilter !== 'Tous' && (
                    <span className={styles.activeFilterChip}>
                      📂 {activeFilter}
                      <button onClick={() => setActiveFilter('Tous')} aria-label={`Retirer le filtre ${activeFilter}`}>✕</button>
                    </span>
                  )}
                  {difficultyFilter !== 'Tous' && (
                    <span className={styles.activeFilterChip}>
                      ⚡ {difficultyFilter}
                      <button onClick={() => setDifficultyFilter('Tous')} aria-label={`Retirer le filtre ${difficultyFilter}`}>✕</button>
                    </span>
                  )}
                </div>
              )}
            </div>

            <div className={styles.viewModeToggle}>
              <button
                onClick={() => setViewMode('grid')}
                className={`${styles.viewModeBtn} ${viewMode === 'grid' ? styles.active : ''}`}
                aria-label="Afficher en grille"
                aria-pressed={viewMode === 'grid'}
              >
                ⊞
              </button>
              <button
                onClick={() => setViewMode('list')}
                className={`${styles.viewModeBtn} ${viewMode === 'list' ? styles.active : ''}`}
                aria-label="Afficher en liste"
                aria-pressed={viewMode === 'list'}
              >
                ☰
              </button>
            </div>
          </div>

          {initialLoading ? (
            <div className={styles.loadingContainer} role="status">
              <div className={styles.loadingSpinner} aria-hidden="true" />
              <p>Chargement des recettes…</p>
            </div>
          ) : error && recipes.length === 0 ? (
            <div className={styles.emptyState}>
              <div className={styles.emptyIcon} aria-hidden="true">⚠️</div>
              <h3 className={styles.emptyTitle}>{error}</h3>
              <p className={styles.emptyDescription}>Vérifiez votre connexion puis réessayez.</p>
              <button className={styles.resetBtn} onClick={() => fetchPage(0)}>
                Réessayer
              </button>
            </div>
          ) : recipes.length === 0 ? (
            <div className={styles.emptyState}>
              <div className={styles.emptyIcon} aria-hidden="true">🔍</div>
              <h3 className={styles.emptyTitle}>Aucune recette trouvée</h3>
              <p className={styles.emptyDescription}>
                Essayez un autre mot-clé ou retirez un filtre.
              </p>
              <button className={styles.resetBtn} onClick={resetFilters}>
                🔄 Réinitialiser les filtres
              </button>
            </div>
          ) : (
            <>
              <div
                className={`${styles.recipesGrid} ${viewMode === 'list' ? styles.listView : ''}`}
                style={{ opacity: fetching && page === 0 ? 0.55 : 1, transition: 'opacity 0.2s ease' }}
              >
                {recipes.map((recipe) => {
                  const src = toImageSrc(recipe.image)
                  const time = totalTime(recipe)
                  const isNew = Date.now() - new Date(recipe.created_at).getTime() < NEW_WINDOW_MS
                  return (
                    <article
                      key={recipe.id}
                      className={`${styles.recipeCard} ${isNew ? styles.newRecipe : ''}`}
                    >
                      <div className={styles.recipeImageContainer}>
                        {src
                          ? <img className={styles.recipeImage} src={src} alt="" loading="lazy" decoding="async" />
                          : <div className={styles.recipeEmoji} aria-hidden="true">🍽️</div>}
                        {isNew && (
                          <div className={styles.recipeBadges}>
                            <span className={styles.newBadge}>Nouveau</span>
                          </div>
                        )}
                      </div>

                      <div className={styles.recipeContent}>
                        <div className={styles.recipeHeader}>
                          <h3 className={styles.recipeName}>
                            <a
                              href={`/recipe/${recipe.id}`}
                              onClick={(e) => { e.preventDefault(); handleRecipeClick(recipe) }}
                            >
                              {recipe.title}
                            </a>
                          </h3>
                          {recipe.description?.trim() && (
                            <p className={styles.recipeDescription}>{recipe.description}</p>
                          )}
                        </div>

                        <div className={styles.recipeChef}>
                          <span className={styles.chefAvatar} aria-hidden="true">👨‍🍳</span>
                          <span className={styles.chefName}>{recipe.author?.trim() || 'Anonyme'}</span>
                        </div>

                        <div className={styles.recipeStats}>
                          <div className={styles.statGroup}>
                            {time && (
                              <span className={styles.statItem}>
                                <span className={styles.statIcon} aria-hidden="true">⏱️</span>
                                <span>{time}</span>
                              </span>
                            )}
                            <span className={styles.statItem}>
                              <span className={styles.statIcon} aria-hidden="true">❤️</span>
                              <span>
                                {formatCount(recipe.likes_count)}
                                <span className="sr-only"> j’aime</span>
                              </span>
                            </span>
                          </div>
                        </div>

                        <div className={styles.recipeFooter}>
                          {recipe.difficulty && (
                            <span
                              className={styles.difficultyBadge}
                              style={{ backgroundColor: getDifficultyColor(recipe.difficulty) }}
                            >
                              {recipe.difficulty}
                            </span>
                          )}
                          {recipe.category && (
                            <span className={styles.categoryBadge}>{recipe.category}</span>
                          )}
                        </div>
                      </div>
                    </article>
                  )
                })}
              </div>

              {hasMore && (
                <div className={styles.loadMore}>
                  <button
                    className={styles.loadMoreBtn}
                    onClick={() => fetchPage(page + 1)}
                    disabled={fetching}
                  >
                    {fetching ? 'Chargement…' : `Voir plus de recettes (${formatCount(totalCount - recipes.length)} restantes)`}
                  </button>
                </div>
              )}
            </>
          )}
        </section>
      </main>
    </div>
  )
}
