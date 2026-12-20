import { useEffect, useId, useRef, useState } from 'react'
import Link from 'next/link'
import Image from 'next/image'
import { PRODUCE } from '../../lib/produce'
import { RULES, getDishInfo } from '../../lib/season'
import { processImageData } from '../../utils/imageUtils'
import Icon from './Icon'
import { hasNavigated, useSeason } from './hooks'

export { Icon }
export * from './hooks'

/* ---------- Illustrations de produits ---------- */
export function Produce({ id, size = 44, className, style }) {
  if (!PRODUCE[id]) return null
  return (
    <svg width={size} height={size} viewBox="0 0 64 64" className={className} style={style} aria-hidden="true" focusable="false">
      <use href={`/produce.svg#${id}`} />
    </svg>
  )
}

// Bouquets de produits débordant du bandeau. Les produits suivent la semaine,
// les positions suivent la page : [droite, haut, taille, rotation]
const BOUQUETS = {
  home: [[4, 46, 92, 0], [64, 76, 84, 8], [92, 150, 44, -18], [-30, 96, 118, -14]],
  season: [[2, 104, 66, 0], [88, 18, 58, -16], [66, 84, 74, 12], [-24, 4, 120, -10], [146, 104, 38, -20]],
  page: [[58, 10, 66, 10], [-12, 24, 92, -10], [112, 52, 40, -18]],
  low: [[-10, 34, 84, -10], [62, 62, 54, 12]],
  tall: [[12, 18, 96, 0], [96, 52, 80, 10], [-26, 108, 120, -12], [86, 138, 52, -16], [168, 24, 42, 14]]
}

export function Bouquet({ layout = 'page', produce }) {
  return BOUQUETS[layout].map(([right, top, size, rotate], i) => {
    const id = produce[i % produce.length]
    return (
      <Produce
        key={`${id}-${i}`} id={id} size={size} className="c-deco"
        style={{ right, top: `calc(${top}px + env(safe-area-inset-top))`, transform: rotate ? `rotate(${rotate}deg)` : undefined }}
      />
    )
  })
}

/* ---------- Structure de page ---------- */
export function Band({ layout = 'page', under, as: Tag = 'header', children, style, ...props }) {
  const season = useSeason()
  return (
    <Tag className={`c-band${under ? ' c-band--under' : ''}`} style={style} {...props}>
      <Bouquet layout={layout} produce={season.week.produce} />
      {children}
    </Tag>
  )
}

/** Bandeau standard des pages secondaires : retour, titre, sous-titre. */
export function PageBand({ title, sub, back, action, under, layout = 'page', children }) {
  return (
    <Band layout={layout} under={under}>
      {(back || action) && (
        <div className="c-band__bar">
          {typeof back === 'string' ? <BackButton fallback={back} /> : back || <span />}
          {action}
        </div>
      )}
      <div className="c-band__copy" style={{ marginTop: back || action ? 8 : 4 }}>
        <h1 className="c-band__title">{title}</h1>
        {sub && <p className="c-band__sub" style={{ marginTop: 4 }}>{sub}</p>}
      </div>
      {children}
    </Band>
  )
}

export function BackButton({ fallback = '/', label = 'Retour', icon = 'back', className = 'c-iconbtn c-iconbtn--band' }) {
  // Vrai lien vers la page parente ; si on vient d'un écran de l'app, on y revient
  const onClick = (event) => {
    if (event.metaKey || event.ctrlKey || event.shiftKey || !hasNavigated()) return
    event.preventDefault()
    window.history.back()
  }
  return <Link href={fallback} className={className} aria-label={label} onClick={onClick}><Icon name={icon} /></Link>
}

export function SectionTitle({ children, produce, action, as: Tag = 'h2' }) {
  return (
    <div className="c-head">
      <Tag className="c-h2">{produce && <Produce id={produce} size={28} />}{children}</Tag>
      {action}
    </div>
  )
}

/* ---------- Personnes ---------- */
const PAIRS = [['#FCE7B6', '#6B4A10'], ['#DCE7F7', '#23436F'], ['#F6DCE4', '#7A2342'], ['#DDF0E2', '#1F5A33'], ['#E3E6EC', '#2C313B']]
const hash = (value) => [...String(value || '')].reduce((sum, char) => (sum * 31 + char.charCodeAt(0)) >>> 0, 7)

export function Avatar({ name, src, userId, me, size = 32, style }) {
  const [broken, setBroken] = useState(false)
  const box = { width: size, height: size, fontSize: Math.round(size * 0.41), ...style }
  if (src && !broken) {
    // eslint-disable-next-line @next/next/no-img-element
    return <img className="c-avatar" src={src} alt="" width={size} height={size} style={box} onError={() => setBroken(true)} />
  }
  const [background, color] = PAIRS[hash(userId || name) % PAIRS.length]
  return (
    <span className={`c-avatar${me ? ' c-avatar--me' : ''}`} style={me ? box : { background, color, ...box }} aria-hidden="true">
      {(name || '?').trim().charAt(0).toUpperCase() || '?'}
    </span>
  )
}

/* ---------- Photos de plats ---------- */
export const photoUrl = (image) => {
  if (!image) return null
  if (typeof image === 'string' && (image.startsWith('http') || image.startsWith('data:image/'))) return image
  const url = processImageData(image, '')
  return url && (url.startsWith('http') || url.startsWith('data:image/')) ? url : null
}

/** Photo, ou à défaut une assiette illustrée : jamais de cadre vide. */
export function DishPhoto({ recipe, sizes = '100vw', priority, alt, className = '', style, artSize = 64, children }) {
  const [broken, setBroken] = useState(false)
  const url = photoUrl(recipe?.image)
  const [art] = getDishInfo(recipe).produce
  return (
    <span className={`c-photo ${className}`} style={style}>
      {url && !broken
        ? (
          <Image
            src={url} alt={alt ?? recipe?.title ?? ''} fill sizes={sizes} priority={priority}
            unoptimized={url.startsWith('data:')} style={{ objectFit: 'cover' }} onError={() => setBroken(true)}
          />
          )
        : (
          <span className="c-photo__none">
            {art
              ? <Produce id={art} size={artSize} />
              : <Icon name="pan" size={Math.round(artSize * 0.7)} strokeWidth={1.6} style={{ color: 'var(--s-raised-border)' }} />}
          </span>
          )}
      {children}
    </span>
  )
}

/** Vignette de grille : photo, titre, pastille du produit de saison. */
export function GridPhoto({ recipe, by, priority }) {
  const { produce } = getDishInfo(recipe)
  return (
    <Link href={`/recipe/${recipe.id}`} className="c-gridphoto">
      <DishPhoto recipe={recipe} sizes="(min-width: 560px) 150px, 33vw" alt="" priority={priority}>
        {produce.length > 0 && <span className="c-gridphoto__mark"><Produce id={produce[0]} size={22} /></span>}
      </DishPhoto>
      <span className="c-gridphoto__title">{recipe.title}</span>
      {by && <span className="c-gridphoto__by" style={{ display: 'block' }}>{by}</span>}
    </Link>
  )
}

/* ---------- Saison ---------- */
export function SeasonBadge({ produce, tint, style }) {
  if (!produce?.length) return null
  const names = produce.slice(0, 2).map(id => PRODUCE[id].name.toLowerCase()).join(', ')
  return (
    <span className={`c-badge${tint ? ' c-badge--tint' : ''}`} style={style}>
      <Produce id={produce[0]} size={22} />De saison · {names}
    </span>
  )
}

export function XpPill({ info }) {
  if (!info.bonus) return <span className="c-xp c-xp--base">+{info.xp} XP</span>
  return <span className="c-xp">+{info.xp} XP{info.challenge ? ' · défi' : ''}</span>
}

export function Bar({ value, max = 100, band, label }) {
  const percent = Math.max(0, Math.min(100, Math.round((value / max) * 100)))
  return (
    <div className={`c-bar${band ? ' c-bar--band' : ''}`} role="progressbar" aria-label={label} aria-valuemin={0} aria-valuemax={max} aria-valuenow={Math.min(value, max)}>
      <span style={{ width: `${percent}%` }} />
    </div>
  )
}

/** Tuile de produit : lien (découvrir) ou bouton à cocher (publier). */
export function ProduceTile({ id, href, pressed, onClick }) {
  const content = (
    <>
      {pressed && <span className="c-tile__ok"><Icon name="check" size={12} strokeWidth={3} /></span>}
      <span className="c-tile__disc"><Produce id={id} size={44} /></span>
      {PRODUCE[id].name}
    </>
  )
  if (href) return <Link className="c-tile" href={href}>{content}</Link>
  return <button type="button" className="c-tile" aria-pressed={!!pressed} onClick={onClick}>{content}</button>
}

export const produceHref = (id) => `/explorer?produit=${id}`

export const plural = (count, word, many = `${word}s`) => `${count} ${count > 1 ? many : word}`

export function LevelCard({ level }) {
  if (!level) {
    return <div className="c-card c-stack c-skel" style={{ height: 104 }} aria-hidden="true" />
  }
  const seasonalDish = RULES.xpDish + RULES.xpSeasonal
  const dishes = Math.ceil(level.remaining / seasonalDish)
  return (
    <section className="c-card c-stack" aria-label="Ton niveau" style={{ padding: '14px 16px' }}>
      <div className="c-head" style={{ alignItems: 'baseline' }}>
        <h2 className="c-h3">Niveau {level.number} · {level.name}</h2>
        <span style={{ fontSize: 14, fontWeight: 700, whiteSpace: 'nowrap' }}>
          {level.xp.toLocaleString('fr-FR')}{level.next ? ` / ${level.next.min.toLocaleString('fr-FR')}` : ''} XP
        </span>
      </div>
      <Bar value={level.percent} label={level.next ? `Progression vers ${level.next.name}` : 'Niveau maximum'} />
      <p className="c-muted c-small" style={{ marginTop: 8 }}>
        {level.next
          ? `Encore ${level.remaining.toLocaleString('fr-FR')} XP pour ${level.next.name}, soit ${plural(dishes, 'plat')} de saison. Le niveau ne repart jamais à zéro.`
          : 'Tu as atteint le dernier niveau. Il ne repart jamais à zéro.'}
      </p>
    </section>
  )
}

/* ---------- Contrôles ---------- */
export function Segmented({ options, value, onChange, label, style }) {
  const onKeyDown = (event) => {
    const step = { ArrowRight: 1, ArrowLeft: -1 }[event.key]
    if (!step) return
    event.preventDefault()
    const index = options.findIndex(o => o.value === value)
    const next = options[(index + step + options.length) % options.length]
    onChange(next.value)
    event.currentTarget.querySelector(`[data-value="${next.value}"]`)?.focus()
  }
  return (
    <div className="c-seg" role="tablist" aria-label={label} onKeyDown={onKeyDown} style={style}>
      {options.map(option => (
        <button
          key={option.value} type="button" role="tab" data-value={option.value}
          aria-selected={option.value === value} tabIndex={option.value === value ? 0 : -1}
          onClick={() => onChange(option.value)}
        >
          {option.label}
        </button>
      ))}
    </div>
  )
}

/** Dialogue natif : focus piégé, Échap et clic à côté pour fermer. */
export function Sheet({ open, onClose, title, children }) {
  const ref = useRef(null)
  const titleId = useId()

  useEffect(() => {
    const dialog = ref.current
    if (!dialog) return undefined
    if (open && !dialog.open) dialog.showModal()
    if (!open && dialog.open) dialog.close()
    if (!open) return undefined
    const previous = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => { document.body.style.overflow = previous }
  }, [open])

  return (
    <dialog
      ref={ref} className="c-sheet" aria-labelledby={titleId} onClose={onClose}
      onClick={(event) => { if (event.target === ref.current) onClose() }}
    >
      {open && (
        <>
          <div className="c-sheet__head">
            <h2 className="c-sheet__title" id={titleId}>{title}</h2>
            <button type="button" className="c-iconbtn c-iconbtn--bare" onClick={onClose} aria-label="Fermer"><Icon name="close" /></button>
          </div>
          <div className="c-sheet__body">{children}</div>
        </>
      )}
    </dialog>
  )
}

export function ConfirmSheet({ open, onClose, onConfirm, title, text, action = 'Supprimer', busy }) {
  return (
    <Sheet open={open} onClose={onClose} title={title}>
      <p className="c-muted c-text">{text}</p>
      <div style={{ display: 'grid', gap: 10, marginTop: 20 }}>
        <button type="button" className="c-btn c-btn--danger c-btn--lg" onClick={onConfirm} disabled={busy}>{busy ? 'Un instant…' : action}</button>
        <button type="button" className="c-btn c-btn--plain" onClick={onClose}>Annuler</button>
      </div>
    </Sheet>
  )
}

/* ---------- Retours ---------- */
export function Empty({ title, children, produce, action, style }) {
  const season = useSeason()
  const art = produce || season.week.produce.slice(0, 3)
  return (
    <div className="c-card c-empty" style={style}>
      <div className="c-empty__art">
        {art.map((id, i) => <Produce key={id} id={id} size={i === 1 ? 72 : 54} />)}
      </div>
      <h3 className="c-h2" style={{ justifyContent: 'center' }}>{title}</h3>
      {children && <p>{children}</p>}
      {action}
    </div>
  )
}

export function ErrorNote({ children, onRetry, style }) {
  return (
    <div className="c-alert" role="alert" style={style}>
      <Icon name="alert" />
      <span>{children}</span>
      {onRetry && <button type="button" onClick={onRetry}>Réessayer</button>}
    </div>
  )
}

export function Loading({ label = 'Chargement' }) {
  const season = useSeason()
  return <div className="c-loading" role="status"><Produce id={season.week.challenge} size={52} />{label}</div>
}

export function toast(message) {
  window.dispatchEvent(new CustomEvent('coco:toast', { detail: message }))
}

export function ToastHost() {
  const [current, setCurrent] = useState(null)
  useEffect(() => {
    let timer
    const show = (event) => {
      clearTimeout(timer)
      setCurrent({ id: Date.now(), text: event.detail })
      timer = setTimeout(() => setCurrent(null), 4200)
    }
    window.addEventListener('coco:toast', show)
    return () => { clearTimeout(timer); window.removeEventListener('coco:toast', show) }
  }, [])
  return <div role="status" aria-live="polite">{current && <div className="c-toast" key={current.id}>{current.text}</div>}</div>
}

export const openAssistant = () => window.dispatchEvent(new Event('coco:assistant'))

/* ---------- Dates ---------- */
export function timeAgo(value) {
  const date = new Date(value)
  const minutes = Math.floor((Date.now() - date.getTime()) / 60000)
  if (Number.isNaN(minutes)) return ''
  if (minutes < 1) return 'à l’instant'
  if (minutes < 60) return `il y a ${minutes} min`
  const hours = Math.floor(minutes / 60)
  if (hours < 24) return `il y a ${hours} h`
  const days = Math.floor(hours / 24)
  if (days === 1) return 'hier'
  if (days < 7) return `il y a ${days} j`
  const sameYear = date.getFullYear() === new Date().getFullYear()
  return date.toLocaleDateString('fr-FR', { day: 'numeric', month: 'short', ...(sameYear ? {} : { year: 'numeric' }) })
}
