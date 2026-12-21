import { useEffect, useMemo, useRef, useState } from 'react'
import { PRODUCE, detectProduce, toList } from '../lib/produce'
import { ErrorNote, Icon, Produce, ProduceTile, Segmented, photoUrl, useSeason } from './ui'

export const CATEGORIES = [
  'Entrée', 'Plat principal', 'Accompagnement', 'Dessert', 'Apéritif', 'Petit-déjeuner', 'Goûter', 'Boisson', 'Sauce',
  'Italien', 'Asiatique', 'Français', 'Végétarien', 'Végan', 'Sans gluten', 'Healthy', 'Autre'
]
export const DIFFICULTIES = ['Très facile', 'Facile', 'Moyen', 'Difficile', 'Expert']
const MAX_PHOTO = 20 * 1024 * 1024

const oneLine = (text) => String(text ?? '').replace(/\s*\n\s*/g, ' ').trim()
const ingredientText = (item) => oneLine(typeof item === 'string' ? item : [item?.quantity, item?.unit, item?.name || item?.ingredient].filter(Boolean).join(' '))
const stepText = (item) => oneLine(typeof item === 'string' ? item : item?.instruction || item?.text || item?.description)
const lines = (text) => text.split('\n').map(line => line.trim()).filter(Boolean)
const withCurrent = (options, value) => (value && !options.includes(value) ? [value, ...options] : options)

/** Formulaire d'un plat : publication (express ou complète) et modification. */
export default function DishForm({ recipe, initialProduce = [], onSubmit, children }) {
  const { week } = useSeason()
  const editing = !!recipe
  const [mode, setMode] = useState(recipe && recipe.form_mode !== 'quick' ? 'complete' : 'quick')
  const quickRecipe = recipe?.form_mode === 'quick'
  const [photo, setPhoto] = useState({ file: null, url: photoUrl(recipe?.image) })
  const [title, setTitle] = useState(recipe?.title || '')
  const [picked, setPicked] = useState(() => (quickRecipe
    ? detectProduce({ ingredients: recipe.ingredients })
    : initialProduce.filter(id => PRODUCE[id])))
  const [fields, setFields] = useState({
    description: recipe?.description || '',
    category: recipe && recipe.category !== 'Photo partagée' ? recipe.category || '' : '',
    difficulty: recipe?.difficulty || 'Facile',
    prepTime: recipe?.prepTime || '',
    cookTime: recipe?.cookTime || '',
    servings: parseInt(recipe?.servings, 10) || 4,
    ingredients: quickRecipe ? '' : toList(recipe?.ingredients).map(ingredientText).filter(Boolean).join('\n'),
    steps: toList(recipe?.instructions).map(stepText).filter(Boolean).join('\n')
  })
  const [errors, setErrors] = useState({})
  const [sending, setSending] = useState(false)
  const [failure, setFailure] = useState('')
  const fileRef = useRef(null)
  const cameraRef = useRef(null)
  const titleRef = useRef(null)
  const photoRef = useRef(null)
  const complete = mode === 'complete'
  // « Prendre en photo » n'a de sens que sur un appareil tactile ; sur ordinateur le navigateur ouvrirait juste les fichiers
  const [canShoot, setCanShoot] = useState(false)
  useEffect(() => { setCanShoot(window.matchMedia('(pointer: coarse)').matches) }, [])

  useEffect(() => () => { if (photo.url?.startsWith('blob:')) URL.revokeObjectURL(photo.url) }, [photo.url])

  // Ce que l'app reconnaît déjà dans le texte n'a pas besoin d'être coché
  const detected = useMemo(() => detectProduce({
    title,
    description: complete ? fields.description : '',
    ingredients: complete ? lines(fields.ingredients) : []
  }), [title, complete, fields.description, fields.ingredients])
  const produce = [...new Set([...detected, ...picked])]
  const tiles = [...new Set([...week.produce, ...picked])]

  const set = (key) => (event) => setFields(prev => ({ ...prev, [key]: event.target.value }))

  const onFile = (event) => {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file) return
    const isImage = file.type.startsWith('image/') || /\.(heic|heif)$/i.test(file.name)
    if (!isImage || file.size > MAX_PHOTO) {
      setErrors(prev => ({ ...prev, photo: isImage ? 'Cette photo dépasse 20 Mo. Choisis-en une plus légère.' : 'Choisis un fichier image.' }))
      return
    }
    setErrors(prev => ({ ...prev, photo: '' }))
    setPhoto({ file, url: URL.createObjectURL(file) })
  }

  const submit = async (event) => {
    event.preventDefault()
    if (sending) return
    const next = {
      photo: !photo.url && !editing && !complete ? 'Ajoute une photo de ton plat.' : '',
      title: !title.trim() ? 'Donne un nom à ton plat.' : ''
    }
    setErrors(next)
    if (next.photo) { photoRef.current?.focus(); return }
    if (next.title) { titleRef.current?.focus(); return }

    const extra = picked.filter(id => !detected.includes(id)).map(id => PRODUCE[id].name)
    const steps = lines(fields.steps)
    const values = complete
      ? {
          title: title.trim(),
          description: fields.description.trim(),
          category: fields.category || 'Autre',
          difficulty: fields.difficulty,
          prepTime: fields.prepTime.trim() || null,
          cookTime: fields.cookTime.trim() || null,
          servings: String(fields.servings),
          ingredients: [...lines(fields.ingredients), ...extra],
          instructions: steps.map((instruction, i) => ({ step: i + 1, instruction }))
        }
      : { title: title.trim(), ingredients: extra }

    setSending(true)
    setFailure('')
    try {
      await onSubmit({ mode, values, file: photo.file, produce })
    } catch (error) {
      setFailure(error?.userMessage || 'L’envoi a échoué. Rien n’est perdu : vérifie ta connexion et réessaie.')
      setSending(false)
    }
  }

  return (
    <form onSubmit={submit} noValidate className="c-dish">
      {/* Une recette complète le reste : repasser en express effacerait ses ingrédients */}
      {(!editing || quickRecipe) && (
        <Segmented
          label="Type de publication" style={{ margin: '16px 16px 0' }} value={mode} onChange={setMode}
          options={[{ value: 'quick', label: 'Express · photo + nom' }, { value: 'complete', label: 'Recette complète' }]}
        />
      )}

      <div style={{ margin: '14px 16px 0' }}>
        {/* Deux entrées : « capture » ouvre directement l'appareil photo (téléphone), l'autre la galerie ou les fichiers */}
        <input ref={fileRef} type="file" accept="image/*,.heic,.heif" onChange={onFile} hidden />
        <input ref={cameraRef} type="file" accept="image/*" capture="environment" onChange={onFile} hidden />
        {photo.url ? (
          <div className="c-dish__photo">
            {/* Aperçu local (blob) : next/image n'apporterait rien ici */}
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={photo.url} alt="Aperçu de ton plat" />
            <div className="c-dish__acts">
              {canShoot && <button type="button" onClick={() => cameraRef.current.click()}><Icon name="camera" size={16} />Reprendre</button>}
              <button type="button" ref={photoRef} onClick={() => fileRef.current.click()}><Icon name="image" size={16} />{canShoot ? 'Changer' : 'Changer la photo'}</button>
            </div>
          </div>
        ) : (
          <div className="c-dish__drop" aria-describedby={errors.photo ? 'photo-err' : undefined}>
            <span className="c-dish__art">{week.produce.slice(0, 3).map((id, i) => <Produce key={id} id={id} size={i === 1 ? 66 : 50} />)}</span>
            <b>Ajoute la photo de ton plat</b>
            <span>{complete ? 'Facultative, mais elle donne faim' : 'Prends-la maintenant ou importe-la'}</span>
            <div className="c-dish__choices">
              {canShoot && (
                <button type="button" className="c-btn" ref={photoRef} aria-invalid={!!errors.photo || undefined} onClick={() => cameraRef.current.click()}>
                  <Icon name="camera" size={18} />Prendre en photo
                </button>
              )}
              <button type="button" className={canShoot ? 'c-btn c-btn--tint' : 'c-btn'} ref={canShoot ? undefined : photoRef} aria-invalid={!!errors.photo || undefined} onClick={() => fileRef.current.click()}>
                <Icon name="image" size={18} />Importer
              </button>
            </div>
          </div>
        )}
        {errors.photo && <p className="c-field__error" id="photo-err" role="alert">{errors.photo}</p>}
      </div>

      <div style={{ margin: '18px 16px 0' }}>
        <label className="c-field__label" htmlFor="titre">Nom du plat</label>
        <input
          id="titre" ref={titleRef} className="c-input" value={title} maxLength={120} autoComplete="off" enterKeyHint={complete ? 'next' : 'done'}
          placeholder="Gratin de poireaux"
          aria-invalid={!!errors.title || undefined} aria-describedby={errors.title ? 'titre-err' : undefined}
          onChange={(event) => { setTitle(event.target.value); if (errors.title) setErrors(prev => ({ ...prev, title: '' })) }}
        />
        {errors.title && <p className="c-field__error" id="titre-err" role="alert">{errors.title}</p>}
      </div>

      <div style={{ margin: '18px 16px 0' }}>
        <p className="c-field__label" id="produits-label">Produits du moment dans ton plat</p>
        <div role="group" aria-labelledby="produits-label" className="c-tiles">
          {tiles.map(id => (
            <ProduceTile
              key={id} id={id} pressed={produce.includes(id)}
              onClick={() => { if (!detected.includes(id)) setPicked(prev => (prev.includes(id) ? prev.filter(p => p !== id) : [...prev, id])) }}
            />
          ))}
        </div>
        {detected.length > 0 && <p className="c-field__hint">Reconnu dans ton texte : {detected.map(id => PRODUCE[id].name.toLowerCase()).join(', ')}.</p>}
      </div>

      {complete && (
        <div style={{ margin: '18px 16px 0' }}>
          <label className="c-field">
            <span className="c-field__label">Description</span>
            <textarea className="c-input" rows={3} value={fields.description} onChange={set('description')} placeholder="Ce qui rend ce plat bon" />
          </label>
          <div className="c-two">
            <label className="c-field">
              <span className="c-field__label">Catégorie</span>
              <select className="c-input" value={fields.category} onChange={set('category')}>
                <option value="">À choisir</option>
                {withCurrent(CATEGORIES, fields.category).map(c => <option key={c}>{c}</option>)}
              </select>
            </label>
            <label className="c-field">
              <span className="c-field__label">Difficulté</span>
              <select className="c-input" value={fields.difficulty} onChange={set('difficulty')}>
                {withCurrent(DIFFICULTIES, fields.difficulty).map(d => <option key={d}>{d}</option>)}
              </select>
            </label>
          </div>
          <div className="c-two">
            <label className="c-field">
              <span className="c-field__label">Préparation</span>
              <input className="c-input" value={fields.prepTime} onChange={set('prepTime')} placeholder="15 min" />
            </label>
            <label className="c-field">
              <span className="c-field__label">Cuisson</span>
              <input className="c-input" value={fields.cookTime} onChange={set('cookTime')} placeholder="25 min" />
            </label>
          </div>
          <div className="c-head" style={{ marginTop: 18 }}>
            <span className="c-field__label" style={{ margin: 0 }}>Portions</span>
            <Stepper value={fields.servings} onChange={(servings) => setFields(prev => ({ ...prev, servings }))} />
          </div>
          <label className="c-field" style={{ marginTop: 18 }}>
            <span className="c-field__label">Ingrédients, un par ligne</span>
            <textarea className="c-input" rows={6} value={fields.ingredients} onChange={set('ingredients')} placeholder={'2 poireaux\n400 g de patates douces\n20 g de beurre'} />
          </label>
          <label className="c-field">
            <span className="c-field__label">Étapes, une par ligne</span>
            <textarea className="c-input" rows={6} value={fields.steps} onChange={set('steps')} placeholder={'Émince les poireaux.\nFais-les fondre au beurre.'} />
          </label>
        </div>
      )}

      {failure && <ErrorNote style={{ margin: '16px 16px 0' }}>{failure}</ErrorNote>}
      {children({ produce, sending })}
    </form>
  )
}

export function Stepper({ value, onChange, min = 1, max = 20 }) {
  return (
    <div className="c-stepper" role="group" aria-label="Portions">
      <button type="button" aria-label="Une portion de moins" disabled={value <= min} onClick={() => onChange(value - 1)}><Icon name="minus" size={18} /></button>
      <output aria-live="polite">{value} pers.</output>
      <button type="button" aria-label="Une portion de plus" disabled={value >= max} onClick={() => onChange(value + 1)}><Icon name="plus" size={18} /></button>
    </div>
  )
}
