/**
 * Produits de saison : nom affiché, article et mots reconnus.
 *
 * `words` s'écrit sans accent, en minuscules. Les mêmes motifs servent à la
 * détection en JavaScript (texte normalisé) et aux filtres PostgREST
 * (`imatch`, voir produceFilter), donc un produit se définit à un seul endroit.
 *
 * Les illustrations portent le même identifiant dans public/produce.svg.
 */
export const PRODUCE = {
  courge: { name: 'Courge', de: 'de la courge', words: ['courges?', 'butternuts?', 'potimarrons?', 'potirons?', 'citrouilles?', 'patidous?'] },
  poireau: { name: 'Poireau', de: 'du poireau', words: ['poireaux?'] },
  clementine: { name: 'Clémentine', de: 'de la clémentine', words: ['clementines?', 'mandarines?', 'oranges?'] },
  chou: { name: 'Chou', de: 'du chou', words: ['choux?', 'choucroutes?', 'brocolis?'] },
  endive: { name: 'Endive', de: 'de l’endive', words: ['endives?', 'chicons?'] },
  poire: { name: 'Poire', de: 'de la poire', words: ['poires?'] },
  kiwi: { name: 'Kiwi', de: 'du kiwi', words: ['kiwis?'] },
  chataigne: { name: 'Châtaigne', de: 'de la châtaigne', words: ['chataignes?', 'marrons?'] },

  asperge: { name: 'Asperge', de: 'de l’asperge', words: ['asperges?'] },
  radis: { name: 'Radis', de: 'du radis', words: ['radis'] },
  fraise: { name: 'Fraise', de: 'de la fraise', words: ['fraises?', 'fraisiers?'] },
  petitpois: { name: 'Petit pois', de: 'du petit pois', words: ['petits? pois'] },
  artichaut: { name: 'Artichaut', de: 'de l’artichaut', words: ['artichauts?'] },
  carotte: { name: 'Carotte', de: 'de la carotte', words: ['carottes?'] },
  epinard: { name: 'Épinard', de: 'de l’épinard', words: ['epinards?'] },
  rhubarbe: { name: 'Rhubarbe', de: 'de la rhubarbe', words: ['rhubarbes?'] },

  tomate: { name: 'Tomate', de: 'de la tomate', words: ['tomates?'] },
  courgette: { name: 'Courgette', de: 'de la courgette', words: ['courgettes?'] },
  aubergine: { name: 'Aubergine', de: 'de l’aubergine', words: ['aubergines?'] },
  poivron: { name: 'Poivron', de: 'du poivron', words: ['poivrons?', 'piperade'] },
  mais: { name: 'Maïs', de: 'du maïs', words: ['mais'] },
  melon: { name: 'Melon', de: 'du melon', words: ['melons?', 'pasteques?'] },
  peche: { name: 'Pêche', de: 'de la pêche', words: ['peches?', 'nectarines?', 'brugnons?'] },
  cerise: { name: 'Cerise', de: 'de la cerise', words: ['cerises?'] },

  champignon: { name: 'Champignon', de: 'du champignon', words: ['champignons?', 'cepes?', 'girolles?', 'pleurotes?'] },
  raisin: { name: 'Raisin', de: 'du raisin', words: ['raisins?'] },
  figue: { name: 'Figue', de: 'de la figue', words: ['figues?'] },
  pomme: { name: 'Pomme', de: 'de la pomme', words: ['pommes?'] }
}

// Faux amis à retirer du texte avant de chercher les produits
const FALSE_FRIENDS = /\b(pommes? de terre|pommes? (dauphines?|duchesses?|noisettes?|sautees?)|choux? (a la creme|chantilly)|pate a choux|tomates? cerises?|fleurs? d'oranger)\b/g

export const normalizeText = (value) => String(value || '')
  .normalize('NFD')
  .replace(/[\u0300-\u036f]/g, '')
  .replace(/[’`]/g, "'")
  .toLowerCase()

const MATCHERS = Object.fromEntries(
  Object.entries(PRODUCE).map(([id, p]) => [id, new RegExp(`\\b(${p.words.join('|')})\\b`)])
)

const toText = (item) => {
  if (!item) return ''
  if (typeof item === 'string') return item
  return [item.name, item.ingredient, item.text].filter(Boolean).join(' ')
}

/** La base renvoie parfois du JSON en texte : on obtient toujours un tableau. */
export const toList = (value) => {
  if (Array.isArray(value)) return value
  if (typeof value === 'string' && value.trim()) {
    try {
      const parsed = JSON.parse(value)
      return Array.isArray(parsed) ? parsed : []
    } catch {
      return value.split('\n').map(line => line.trim()).filter(Boolean)
    }
  }
  return []
}

/** Identifiants des produits trouvés dans le titre, la description et les ingrédients. */
export function detectProduce(recipe, allowed = Object.keys(PRODUCE)) {
  if (!recipe) return []
  const parts = [recipe.title, recipe.description, ...toList(recipe.ingredients).map(toText)]
  // « maïs » et « mais » se confondent sans accent : on exige le tréma ou le contexte
  const raw = parts.filter(Boolean).join(' . ')
  const hasMais = /ma[ïÏ]s/i.test(raw.normalize('NFC'))
  const text = normalizeText(raw).replace(FALSE_FRIENDS, (m) => (m.startsWith('tomate') ? 'tomate' : ' '))
  return allowed.filter(id => (id === 'mais' ? hasMais : MATCHERS[id].test(text)))
}

const ACCENTS = { a: '[aàâä]', c: '[cç]', e: '[eéèêë]', i: '[iîï]', o: '[oôö]', u: '[uùûü]' }
const accentTolerant = (word) => word.replace(/[aceiou]/g, l => ACCENTS[l])

// `ingredients` est une colonne json (pas jsonb) : pas d'opérateur « contient »,
// on regarde donc les premières lignes une à une.
const SEARCHED_COLUMNS = ['title', 'description', ...Array.from({ length: 12 }, (_, i) => `ingredients->>${i}`)]

/** Filtre `or` PostgREST qui retrouve les plats contenant un des produits donnés. */
export function produceFilter(ids) {
  const words = ids
    .filter(id => PRODUCE[id])
    .flatMap(id => (id === 'mais' ? ['ma[ïÏ]s'] : PRODUCE[id].words.map(accentTolerant)))
  if (words.length === 0) return null
  const pattern = `"[[:<:]](${words.join('|')})[[:>:]]"`
  return SEARCHED_COLUMNS.map(column => `${column}.imatch.${pattern}`).join(',')
}

/** « Courge, poireau et clémentine » */
export function produceSentence(ids) {
  const names = ids.map(id => PRODUCE[id]?.name).filter(Boolean)
    .map((name, i) => (i === 0 ? name : name.charAt(0).toLowerCase() + name.slice(1)))
  if (names.length < 2) return names.join('')
  return `${names.slice(0, -1).join(', ')} et ${names[names.length - 1]}`
}
