import { useCallback, useEffect, useState } from 'react'
import Head from 'next/head'
import Link from 'next/link'
import { useRouter } from 'next/router'
import { useAuth } from '../components/AuthContext'
import Trophies from '../components/Trophies'
import NotificationSettings from '../components/NotificationSettings'
import {
  Avatar, Band, Empty, ErrorNote, GridPhoto, Icon, LevelCard, Loading, SectionTitle, Segmented, Sheet,
  openAssistant, toast, useLevel, useSeason, useSeasonData
} from '../components/ui'
import { SeasonMedal } from '../components/ui/Medals'
import { RULES } from '../lib/season'
import { supabase } from '../lib/supabase'
import { logError, logUserInteraction } from '../utils/logger'
import { updateProfileWithValidation } from '../utils/profileUtils'

const TABS = ['overview', 'recipes', 'trophies']
const FIELDS = { display_name: '', bio: '', location: '', website: '', phone: '', date_of_birth: '', is_private: false }
const fromProfile = (profile) => Object.fromEntries(Object.entries(FIELDS).map(([key, empty]) => [key, profile?.[key] || empty]))
const longDate = (value) => (value ? new Date(value).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' }) : null)

function EditSheet({ open, onClose, profile, userId, onSaved }) {
  const [form, setForm] = useState(FIELDS)
  const [errors, setErrors] = useState({})
  const [failure, setFailure] = useState(false)
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    if (open) { setForm(fromProfile(profile)); setErrors({}); setFailure(false) }
  }, [open, profile])

  const save = async (event) => {
    event.preventDefault()
    setSaving(true)
    setErrors({})
    setFailure(false)
    try {
      const result = await updateProfileWithValidation(userId, form)
      if (!result.success) {
        const invalid = result.validation?.errors || {}
        if (/déjà utilisé/.test(result.error || '')) invalid.display_name = 'Ce nom est déjà pris.'
        if (!Object.keys(invalid).length) throw new Error(result.error || 'Profil non enregistré')
        setErrors(invalid)
        return
      }
      onSaved(result.profile, result.newTrophies || [])
      logUserInteraction('UPDATE_PROFILE', 'profil-form', { userId })
    } catch (error) {
      logError('Enregistrement du profil', error)
      setFailure(true)
    } finally {
      setSaving(false)
    }
  }

  const field = (key, label, props = {}) => {
    const Tag = props.rows ? 'textarea' : 'input'
    return (
      <div className="c-field">
        <label className="c-field__label" htmlFor={`p-${key}`}>{label}</label>
        <Tag
          id={`p-${key}`} className="c-input" value={form[key]} aria-invalid={!!errors[key] || undefined} aria-describedby={errors[key] ? `e-${key}` : undefined}
          onChange={(e) => setForm(prev => ({ ...prev, [key]: e.target.value }))} {...props}
        />
        {errors[key] && <p className="c-field__error" id={`e-${key}`} role="alert">{errors[key]}</p>}
      </div>
    )
  }

  return (
    <Sheet open={open} onClose={onClose} title="Modifier le profil">
      <form onSubmit={save} noValidate>
        {field('display_name', 'Nom affiché', { autoComplete: 'nickname', maxLength: 30 })}
        {field('bio', 'Bio', { rows: 3, maxLength: 500, placeholder: 'Ce que tu aimes cuisiner' })}
        {field('location', 'Ville', { autoComplete: 'address-level2' })}
        {field('website', 'Site web', { type: 'url', placeholder: 'https://' })}
        {field('phone', 'Téléphone', { type: 'tel', autoComplete: 'tel' })}
        {field('date_of_birth', 'Date de naissance', { type: 'date', value: String(form.date_of_birth).split('T')[0] })}
        <label className="c-check" style={{ marginTop: 14 }}>
          <input type="checkbox" checked={!!form.is_private} onChange={(e) => setForm(prev => ({ ...prev, is_private: e.target.checked }))} />
          <span>Profil privé : je n’apparais pas dans les suggestions d’amis</span>
        </label>
        {failure && <ErrorNote style={{ marginTop: 14 }}>Le profil n’a pas été enregistré. Réessaie.</ErrorNote>}
        <div style={{ display: 'grid', gap: 10, marginTop: 20 }}>
          <button type="submit" className="c-btn c-btn--lg" disabled={saving}>{saving ? 'Enregistrement…' : 'Enregistrer'}</button>
          <button type="button" className="c-btn c-btn--plain" onClick={onClose}>Annuler</button>
        </div>
      </form>
    </Sheet>
  )
}

export default function Profil() {
  const router = useRouter()
  const { user, loading, signOut } = useAuth()
  const season = useSeason()
  const { data: seasonData } = useSeasonData()
  const [refresh, setRefresh] = useState(0)
  const { stats, level } = useLevel(user?.id, seasonData)
  const [profile, setProfile] = useState(null)
  const [dishes, setDishes] = useState(null)
  const [total, setTotal] = useState(null)
  const [likes, setLikes] = useState(null)
  const [failed, setFailed] = useState(false)
  const [menu, setMenu] = useState(false)
  const [editing, setEditing] = useState(false)
  const userId = user?.id

  const tab = TABS.includes(router.query.tab) ? router.query.tab : 'overview'
  const setTab = (next) => router.replace(next === 'overview' ? '/profil' : `/profil?tab=${next}`, undefined, { shallow: true, scroll: false })

  useEffect(() => {
    if (!loading && !user) router.replace(`/login?redirect=${encodeURIComponent('/profil')}`)
  }, [loading, user, router])

  const load = useCallback(async () => {
    if (!userId) return
    setFailed(false)
    try {
      const [response, recipes, liked] = await Promise.all([
        fetch(`/api/profile?user_id=${userId}`),
        supabase.from('recipes').select('id, title, image, ingredients, description, created_at', { count: 'exact' })
          .eq('user_id', userId).order('created_at', { ascending: false }).limit(9),
        supabase.from('recipes').select('likes_count').eq('user_id', userId).gt('likes_count', 0)
      ])
      if (recipes.error) throw recipes.error
      if (response.ok) setProfile(await response.json())
      else if (response.status !== 404) logError('Profil', new Error(`HTTP ${response.status}`))
      setDishes(recipes.data)
      setTotal(recipes.count)
      setLikes((liked.data || []).reduce((sum, r) => sum + r.likes_count, 0))
    } catch (error) {
      logError('Chargement du profil', error)
      setFailed(true)
    }
  }, [userId])

  useEffect(() => { load() }, [load, refresh])
  const onTrophy = useCallback(() => setRefresh(n => n + 1), [])

  const leave = async () => {
    setMenu(false)
    const { error } = await signOut()
    if (error) toast('La déconnexion n’a pas fonctionné. Réessaie.')
    else router.push('/presentation')
  }

  if (!user) return <div className="c-page"><Head><title>Profil · COCO</title></Head><Loading /></div>

  const name = profile?.display_name || user.user_metadata?.display_name || user.email?.split('@')[0] || 'Toi'
  const mine = seasonData?.ranking.find(r => r.user_id === userId)?.count || 0
  const won = mine >= RULES.goalPersonal
  const trophies = stats?.trophies?.unlocked?.length
  const info = [
    ['Email', user.email], ['Bio', profile?.bio], ['Ville', profile?.location], ['Site web', profile?.website],
    ['Téléphone', profile?.phone], ['Date de naissance', longDate(profile?.date_of_birth)],
    ['Visibilité', profile && (profile.is_private ? 'Profil privé' : 'Profil public')], ['Membre depuis', longDate(user.created_at)]
  ]
  const missing = profile ? info.filter(([, value]) => !value).map(([label]) => label.toLowerCase()) : []
  const firstDish = <Empty style={{ marginTop: 12 }} title="Ton premier plat t’attend" action={<Link className="c-btn" href="/share-photo"><Icon name="camera" size={18} />Publier un plat</Link>}>Une photo et un nom suffisent.</Empty>

  return (
    <div className="c-page">
      <Head><title>{`${name} · COCO`}</title></Head>
      <Band layout="page" style={{ minHeight: 150, boxSizing: 'border-box' }}>
        <div className="c-band__bar">
          <span />
          <button type="button" className="c-iconbtn c-iconbtn--band" aria-label="Réglages" aria-haspopup="dialog" onClick={() => setMenu(true)}><Icon name="settings" /></button>
        </div>
      </Band>

      <section className="c-who">
        <Avatar name={name} src={profile?.avatar_url} userId={userId} me size={96} />
        <h1>{name}</h1>
        <p className="c-muted" style={{ marginTop: 2, minHeight: 21, fontSize: 15 }}>{level && `Niveau ${level.number} · ${level.name}`}</p>
        {profile?.bio && <p className="c-text" style={{ maxWidth: '44ch', margin: '8px auto 0', overflowWrap: 'anywhere' }}>{profile.bio}</p>}
        <button type="button" className="c-btn c-btn--plain c-btn--sm" style={{ marginTop: 12 }} disabled={!profile} onClick={() => setEditing(true)}><Icon name="edit" size={18} />Modifier le profil</button>
      </section>

      <div className="c-card c-stats">
        <Link href="/mes-recettes"><b>{total ?? '–'}</b><span>{total > 1 ? 'plats' : 'plat'}</span></Link>
        <Link href="/amis"><b>{stats?.friendsCount ?? '–'}</b><span>{stats?.friendsCount > 1 ? 'amis' : 'ami'}</span></Link>
        <div><b>{likes ?? '–'}</b><span>j’aime reçus</span></div>
      </div>

      {failed && <ErrorNote style={{ margin: '14px 16px 0' }} onRetry={load}>Ton profil n’a pas pu se charger en entier.</ErrorNote>}

      <Segmented
        label="Sections du profil" style={{ margin: '18px 16px 0' }} value={tab} onChange={setTab}
        options={[{ value: 'overview', label: 'Profil' }, { value: 'recipes', label: 'Plats' }, { value: 'trophies', label: 'Trophées' }]}
      />

      {tab === 'overview' && (
        <>
          <LevelCard level={level} />
          <section className="c-section">
            <SectionTitle action={<button type="button" className="c-link" onClick={() => setTab('trophies')}>Tout voir</button>}>Badges et trophées</SectionTitle>
            <div className="c-card c-pad" style={{ display: 'flex', alignItems: 'center', gap: 14, marginTop: 12 }}>
              <div style={{ flexShrink: 0 }}><SeasonMedal produce={season.produce} dim={!won} /></div>
              <p style={{ flex: 1 }}>
                <b style={{ fontSize: 16 }}>Badge {season.name}</b>
                <span className="c-muted" style={{ display: 'block', marginTop: 2, fontSize: 14 }}>
                  {won ? 'Décroché cette saison.' : `${mine} / ${RULES.goalPersonal} plats publiés cette saison.`}
                  {trophies !== undefined && ` ${trophies === 0 ? 'Pas encore de trophée.' : trophies === 1 ? '1 trophée gagné.' : `${trophies} trophées gagnés.`}`}
                </span>
              </p>
            </div>
          </section>
          <section className="c-section">
            <SectionTitle produce={season.week.produce[0]} action={total > 0 && <Link className="c-link" href="/mes-recettes">Tout voir</Link>}>Mes plats</SectionTitle>
            {!dishes && !failed && <Loading />}
            {dishes?.length === 0 && firstDish}
            {dishes?.length > 0 && <div className="c-grid" style={{ marginTop: 12 }}>{dishes.slice(0, 3).map(d => <GridPhoto key={d.id} recipe={d} />)}</div>}
          </section>
          <section className="c-section">
            <h2 className="c-h2">Mes informations</h2>
            <dl className="c-card c-info" style={{ marginTop: 12, padding: '4px 16px' }}>
              {info.filter(([, value]) => value).map(([label, value]) => (
                <div key={label}><dt>{label}</dt><dd>{label === 'Site web' && /^https?:\/\//i.test(value) ? <a className="c-link" href={value} target="_blank" rel="noreferrer">{value}</a> : value}</dd></div>
              ))}
            </dl>
            {missing.length > 0 && <p className="c-note" style={{ marginTop: 12 }}>À compléter : {missing.join(', ')}. Un profil complet rapporte de l’XP.</p>}
          </section>
          <section className="c-section">
            <h2 className="c-h2">Notifications</h2>
            <NotificationSettings />
          </section>
        </>
      )}

      {tab === 'recipes' && (
        <section style={{ margin: '4px 16px 0' }}>
          {!dishes && !failed && <Loading />}
          {dishes?.length === 0 && firstDish}
          {dishes?.length > 0 && (
            <>
              <div className="c-grid" style={{ marginTop: 14 }}>{dishes.map(d => <GridPhoto key={d.id} recipe={d} />)}</div>
              <Link className="c-btn c-btn--plain c-btn--block" style={{ marginTop: 18 }} href="/mes-recettes">Gérer mes plats</Link>
            </>
          )}
        </section>
      )}

      {tab === 'trophies' && <section style={{ margin: '14px 16px 0' }}><Trophies userId={userId} onChange={onTrophy} /></section>}

      <Sheet open={menu} onClose={() => setMenu(false)} title="Réglages">
        <div className="c-menu">
          <button type="button" disabled={!profile} onClick={() => { setMenu(false); setEditing(true) }}><Icon name="edit" />Modifier le profil</button>
          <Link href="/mes-recettes"><Icon name="book" />Mes recettes</Link>
          <Link href="/amis"><Icon name="users" />Mes amis</Link>
          <button type="button" onClick={() => { setMenu(false); openAssistant() }}><Icon name="bulb" />Assistant cuisine</button>
          <Link href="/about"><Icon name="leaf" />À propos de COCO</Link>
          <button type="button" className="c-menu__danger" onClick={leave}><Icon name="logout" />Se déconnecter</button>
        </div>
      </Sheet>
      <EditSheet
        open={editing} onClose={() => setEditing(false)} profile={profile} userId={userId}
        onSaved={(next, trophiesWon) => {
          setProfile(next)
          setEditing(false)
          toast(trophiesWon.length ? `Profil enregistré. Trophée gagné : ${trophiesWon[0].name || 'nouveau trophée'}` : 'Profil enregistré')
        }}
      />
    </div>
  )
}
