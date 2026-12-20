/** Niveaux COCO. L'XP ne repart jamais à zéro, même au changement de saison. */
export const LEVELS = [
  { min: 0, name: 'Nouveau chef' },
  { min: 200, name: 'Apprenti' },
  { min: 500, name: 'Commis' },
  { min: 900, name: 'Cuisinier' },
  { min: 1400, name: 'Chef' },
  { min: 2000, name: 'Chef émérite' },
  { min: 2700, name: 'Chef expert' },
  { min: 3500, name: 'Chef maître' },
  { min: 4400, name: 'Chef légendaire' },
  { min: 5400, name: 'Icône culinaire' }
]

export const XP_SOURCES = { dish: 50, friend: 20, profilePercent: 2 }

export function computeXp({ recipesCount = 0, friendsCount = 0, profileCompleteness = 0, trophyPoints = 0, seasonBonus = 0 } = {}) {
  return recipesCount * XP_SOURCES.dish
    + friendsCount * XP_SOURCES.friend
    + profileCompleteness * XP_SOURCES.profilePercent
    + trophyPoints
    + seasonBonus
}

export function getLevel(xp) {
  let index = 0
  LEVELS.forEach((level, i) => { if (xp >= level.min) index = i })
  const level = LEVELS[index]
  const next = LEVELS[index + 1] || null
  return {
    number: index + 1,
    name: level.name,
    xp,
    next,
    remaining: next ? next.min - xp : 0,
    percent: next ? Math.round(((xp - level.min) / (next.min - level.min)) * 100) : 100
  }
}
