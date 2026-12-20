/**
 * Saisons COCO : calendrier, défi de la semaine et XP.
 *
 * Toutes les règles du jeu sont ici. Les chiffres (objectifs, XP) se changent
 * dans RULES, tous les écrans suivent.
 *
 * - 4 saisons civiles, changement à minuit, heure de Paris.
 * - Seul le classement de saison repart à zéro ; le niveau, jamais.
 * - Les bonus d'XP comptent à partir de la première saison (1er décembre 2026).
 */
import { PRODUCE, detectProduce } from './produce'

export const RULES = {
  goalPersonal: 12, // plats pour le badge de saison
  goalCircle: 60, // plats du cercle réunis
  xpDish: 50, // un plat publié
  xpSeasonal: 50, // en plus, s'il contient un produit du moment (XP ×2)
  xpChallenge: 50 // en plus, s'il relève le défi de sa semaine
}

const ZONE = 'Europe/Paris'
const DAY_MS = 86400000
export const FIRST_SEASON_DAY = '2026-12-01'

const SEASONS = {
  hiver: {
    name: 'Hiver', de: 'd’hiver', this: 'cet hiver', startMonth: 12,
    produce: ['chataigne', 'courge', 'poireau', 'clementine', 'chou', 'endive', 'poire', 'kiwi']
  },
  printemps: {
    name: 'Printemps', de: 'de printemps', this: 'ce printemps', startMonth: 3,
    produce: ['radis', 'asperge', 'epinard', 'carotte', 'petitpois', 'artichaut', 'fraise', 'rhubarbe']
  },
  ete: {
    name: 'Été', de: 'd’été', this: 'cet été', startMonth: 6,
    produce: ['cerise', 'courgette', 'tomate', 'melon', 'aubergine', 'peche', 'poivron', 'mais']
  },
  automne: {
    name: 'Automne', de: 'd’automne', this: 'cet automne', startMonth: 9,
    produce: ['figue', 'raisin', 'champignon', 'pomme', 'courge', 'poire', 'chataigne', 'poireau']
  }
}
const ORDER = ['hiver', 'printemps', 'ete', 'automne']

const partsFormat = new Intl.DateTimeFormat('en-CA', {
  timeZone: ZONE, year: 'numeric', month: '2-digit', day: '2-digit'
})
const hourFormat = new Intl.DateTimeFormat('en-GB', { timeZone: ZONE, hour: '2-digit', hourCycle: 'h23' })

/** Jour civil à Paris : « 2026-12-20 » */
export const parisDay = (date = new Date()) => partsFormat.format(new Date(date))

const dayNumber = (day) => Math.round(Date.parse(`${day}T00:00:00Z`) / DAY_MS)
const dayFromNumber = (n) => new Date(n * DAY_MS).toISOString().slice(0, 10)
// 0 = lundi … 6 = dimanche
const weekday = (n) => (((n + 3) % 7) + 7) % 7

/** Instant UTC (ISO) où commence ce jour à Paris, pour filtrer created_at. */
export function parisMidnight(day) {
  const utc = Date.parse(`${day}T00:00:00Z`)
  for (const offset of [1, 2]) {
    const instant = new Date(utc - offset * 3600000)
    if (hourFormat.format(instant) === '00' && parisDay(instant) === day) return instant.toISOString()
  }
  return new Date(utc - 3600000).toISOString()
}

const longDate = (day, options) => new Intl.DateTimeFormat('fr-FR', { timeZone: 'UTC', ...options })
  .format(new Date(`${day}T00:00:00Z`))

const shortDay = (day) => {
  const label = longDate(day, { day: 'numeric', month: 'short' })
  return label.replace(/^1 /, '1er ')
}

/** Saison qui contient cette date. `end` est le premier jour de la suivante. */
export function getSeason(date = new Date()) {
  const day = typeof date === 'string' && date.length === 10 ? date : parisDay(date)
  const [year, month] = day.split('-').map(Number)
  const index = Math.floor((month % 12) / 3)
  const key = ORDER[index]
  const startYear = key === 'hiver' && month !== 12 ? year - 1 : year
  const { name, de, this: thisSeason, startMonth, produce } = SEASONS[key]
  const pad = (m) => String(m).padStart(2, '0')
  const start = `${startYear}-${pad(startMonth)}-01`
  const end = key === 'hiver' ? `${startYear + 1}-03-01` : `${startYear}-${pad(startMonth + 3)}-01`
  const firstYear = Number(FIRST_SEASON_DAY.slice(0, 4))
  const number = (startYear - firstYear) * 4 + index + (key === 'hiver' ? 0 : -4) + 1

  return {
    key,
    name,
    de,
    thisSeason,
    produce,
    number, // Saison 1 = hiver 2026-2027 ; 0 ou moins : avant les saisons
    start,
    end,
    lastDay: dayFromNumber(dayNumber(end) - 1),
    year: key === 'hiver' ? `${startYear}-${startYear + 1}` : String(startYear),
    label: `${name} ${key === 'hiver' ? `${startYear}-${String(startYear + 1).slice(2)}` : startYear}`
  }
}

/** Semaine du lundi au dimanche, numérotée depuis le début de la saison. */
export function getWeek(date = new Date()) {
  const season = getSeason(date)
  const today = dayNumber(typeof date === 'string' && date.length === 10 ? date : parisDay(date))
  const first = dayNumber(season.start)
  const last = dayNumber(season.lastDay)
  const firstMonday = first - weekday(first)
  const number = Math.floor((today - firstMonday) / 7) + 1
  const total = Math.floor((last - firstMonday) / 7) + 1
  const monday = firstMonday + (number - 1) * 7
  const challenge = season.produce[(number - 1) % season.produce.length]
  const shift = season.produce.indexOf(challenge)

  return {
    number,
    total,
    start: dayFromNumber(Math.max(monday, first)),
    end: dayFromNumber(Math.min(monday + 7, last + 1)),
    challenge,
    // Produits du moment, celui du défi en tête
    produce: [...season.produce.slice(shift), ...season.produce.slice(0, shift)]
  }
}

/** Tout ce qu'un écran affiche sur la saison en cours. */
export function getSeasonInfo(date = new Date()) {
  const season = getSeason(date)
  const week = getWeek(date)
  const today = dayNumber(parisDay(date))
  const daysLeft = dayNumber(season.end) - today
  return {
    ...season,
    week,
    daysLeft,
    dates: `${shortDay(season.start)} → ${shortDay(season.lastDay)}`,
    endLabel: longDate(season.lastDay, { month: 'long' }),
    monthLabel: longDate(parisDay(date), { month: 'long' })
  }
}

/**
 * Ce que vaut un plat : produits, défi, XP.
 * La saison et le défi retenus sont ceux du jour de publication.
 */
export function getDishInfo(recipe) {
  const date = recipe?.created_at || new Date()
  const season = getSeason(date)
  const produce = detectProduce(recipe, season.produce)
  const seasonal = produce.length > 0
  const inSeasonEra = season.number >= 1
  const challenge = inSeasonEra && produce.includes(getWeek(date).challenge)
  const bonus = inSeasonEra
    ? (seasonal ? RULES.xpSeasonal : 0) + (challenge ? RULES.xpChallenge : 0)
    : 0
  return { season: season.key, produce, seasonal, challenge, bonus, xp: RULES.xpDish + bonus }
}

/** XP d'un plat publié maintenant avec ces produits. */
export function previewXp(produceIds, date = new Date()) {
  const season = getSeason(date)
  const inSeason = produceIds.filter(id => season.produce.includes(id))
  const challenge = inSeason.includes(getWeek(date).challenge)
  return {
    seasonal: inSeason.length > 0,
    challenge,
    xp: RULES.xpDish + (inSeason.length ? RULES.xpSeasonal : 0) + (challenge ? RULES.xpChallenge : 0)
  }
}

export const produceName = (id) => PRODUCE[id]?.name || ''
