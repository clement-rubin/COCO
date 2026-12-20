import { supabase } from './supabase'
import { FIRST_SEASON_DAY, RULES, getDishInfo, getSeason, getSeasonInfo, getWeek, parisDay, parisMidnight } from './season'

const PAGE = 1000 // Supabase ne renvoie jamais plus de 1000 lignes à la fois
const TTL_MS = 45000
let cache = { at: 0, day: '', data: null }

async function fetchDishes(sinceDay) {
  const rows = []
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await supabase
      .from('recipes')
      .select('id, title, description, ingredients, user_id, author, created_at, likes_count')
      .gte('created_at', parisMidnight(sinceDay))
      .order('created_at', { ascending: false })
      .order('id')
      .range(from, from + PAGE - 1)
    if (error) throw error
    rows.push(...data)
    if (data.length < PAGE) return rows
  }
}

// À égalité de plats, la même personne reste devant d'un écran à l'autre
const rank = (dishes, people) => {
  const counts = new Map()
  dishes.forEach(d => d.user_id && counts.set(d.user_id, (counts.get(d.user_id) || 0) + 1))
  return [...counts.entries()]
    .map(([user_id, count]) => ({ user_id, count, ...people.get(user_id) }))
    .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name, 'fr'))
}

const best = (dishes) => [...dishes].sort((a, b) =>
  (b.likes_count || 0) - (a.likes_count || 0) || new Date(a.created_at) - new Date(b.created_at)
)[0] || null

const previousDay = (day) => new Date(Date.parse(`${day}T00:00:00Z`) - 86400000).toISOString().slice(0, 10)

/**
 * Saison en cours, calculée depuis les plats publiés : aucun tableau dédié en base.
 * Gardé 45 s en mémoire, car l'accueil et la page Saison le demandent tous les deux.
 */
export async function getSeasonData(now = new Date()) {
  const day = parisDay(now)
  if (cache.data && cache.day === day && Date.now() - cache.at < TTL_MS) return cache.data

  const info = getSeasonInfo(now)
  const monthStart = `${day.slice(0, 7)}-01`
  // Novembre 2026 sert d'archive « avant les saisons »
  const dishes = await fetchDishes('2026-11-01')

  const { data: profiles, error: profilesError } = await supabase
    .from('profiles')
    .select('user_id, display_name, avatar_url')
    .in('user_id', [...new Set(dishes.map(d => d.user_id).filter(Boolean))])
  if (profilesError) throw profilesError

  const people = new Map()
  dishes.forEach(d => people.set(d.user_id, { name: (d.author || 'Quelqu’un').trim(), avatar_url: null }))
  profiles.forEach(p => people.set(p.user_id, {
    name: (p.display_name || people.get(p.user_id)?.name || 'Quelqu’un').trim(),
    avatar_url: p.avatar_url || null
  }))

  const between = (start, end) => {
    const from = Date.parse(parisMidnight(start))
    const to = end ? Date.parse(parisMidnight(end)) : Infinity
    return dishes.filter(d => {
      const at = Date.parse(d.created_at)
      return at >= from && at < to
    })
  }
  const challengeDishes = (week) => between(week.start, week.end).filter(d => getDishInfo(d).challenge)

  const seasonDishes = between(info.start, info.end)
  const thisWeek = challengeDishes(info.week)
  const participants = [...new Map(thisWeek.map(d => [d.user_id, { user_id: d.user_id, ...people.get(d.user_id) }])).values()]

  // Plat de la semaine : le plat du défi précédent le plus aimé
  const previousWeek = getWeek(previousDay(info.week.start))
  const winner = best(challengeDishes(previousWeek))

  const bonusXp = {}
  between(FIRST_SEASON_DAY).forEach(d => {
    const { bonus } = getDishInfo(d)
    if (bonus) bonusXp[d.user_id] = (bonusXp[d.user_id] || 0) + bonus
  })

  // Saisons terminées, de la plus récente à la plus ancienne, puis novembre 2026
  const archives = []
  for (let s = getSeason(previousDay(info.start)); s.number >= 1; s = getSeason(previousDay(s.start))) {
    archives.push({ key: s.key, label: s.label, produce: s.produce[0], ranking: rank(between(s.start, s.end), people) })
  }
  archives.push({
    key: 'automne',
    label: 'Novembre 2026, avant les saisons',
    produce: 'chataigne',
    ranking: rank(between('2026-11-01', FIRST_SEASON_DAY), people)
  })

  const data = {
    now: now.toISOString(),
    ranking: rank(seasonDishes, people),
    monthRanking: rank(between(monthStart), people),
    circleTotal: seasonDishes.length,
    challenge: {
      produce: info.week.challenge,
      participants
    },
    dishOfWeek: winner && {
      id: winner.id,
      title: winner.title,
      likes: winner.likes_count || 0,
      produce: previousWeek.challenge,
      author: people.get(winner.user_id)?.name || winner.author
    },
    bonusXp,
    archives,
    rules: RULES
  }
  cache = { at: Date.now(), day, data }
  return data
}
