import { useEffect } from 'react'
import Head from 'next/head'
import Link from 'next/link'
import { useRouter } from 'next/router'
import { useAuth } from '../components/AuthContext'
import NotificationCenter from '../components/NotificationCenter'
import Feed, { FeedSkeleton } from '../components/Feed'
import { Avatar, Band, Bar, Icon, Produce, ProduceTile, SectionTitle, produceHref, useSeason, useSeasonData } from '../components/ui'
import { PRODUCE, produceSentence } from '../lib/produce'
import { RULES } from '../lib/season'

/** Les trois premiers ; si je n'y suis pas, je prends la dernière place affichée. */
function rankingPreview(ranking, userId) {
  const rows = ranking.map((person, i) => ({ ...person, position: i + 1, me: person.user_id === userId }))
  const mine = rows.find(r => r.me)
  const top = rows.slice(0, 3)
  if (!userId || top.some(r => r.me)) return top
  return [...rows.slice(0, 2), mine || { user_id: userId, position: null, count: 0, me: true }]
}

function RankingRow({ ranking, user }) {
  const rows = rankingPreview(ranking, user.id)
  const name = user.user_metadata?.display_name || user.email
  const spoken = rows
    .map(r => `${r.position ? `${r.position}e` : 'pas encore classé'} ${r.me ? 'toi' : r.name}, ${r.count} ${r.count > 1 ? 'plats' : 'plat'}`)
    .join(' ; ')
  return (
    <Link href="/progression#classement" className="c-card c-rankrow" aria-label={`Classement de la saison : ${spoken}`}>
      <span style={{ flex: 1, fontSize: 15, fontWeight: 800 }}>Classement</span>
      {rows.map(row => (
        <span key={row.user_id} className="c-rankrow__item" style={row.me ? { color: 'var(--s-deep-ink)' } : undefined}>
          {row.position && <i style={row.me ? { color: 'var(--s-ink)' } : undefined}>{row.position}</i>}
          <Avatar name={row.me ? name : row.name} src={row.avatar_url} userId={row.user_id} me={row.me} size={28} />
          {row.count}
        </span>
      ))}
      <Icon name="next" style={{ color: 'var(--muted)' }} />
    </Link>
  )
}

export default function Home({ initialSeason }) {
  const { user, loading } = useAuth()
  const router = useRouter()
  const season = useSeason()
  const { data } = useSeasonData(initialSeason)
  const { week } = season
  const myDishes = data?.ranking.find(r => r.user_id === user?.id)?.count || 0
  const done = data?.challenge.participants || []
  const iDidIt = done.some(p => p.user_id === user?.id)

  useEffect(() => {
    if (!loading && !user) router.replace('/presentation')
  }, [loading, user, router])

  return (
    <div className="c-page">
      <Head>
        <title>COCO · Les plats de ton cercle</title>
        <meta name="description" content="Publie tes plats, cuisine de saison et regarde ce que ton cercle a mijoté." />
      </Head>

      <Band layout="home">
        <div className="c-band__bar">
          <span className="c-wordmark">COCO<Produce id={week.produce[1]} size={18} style={{ marginTop: 4 }} /></span>
          <div style={{ display: 'flex', gap: 8 }}>
            <Link href="/explorer?recherche" className="c-iconbtn c-iconbtn--band" aria-label="Rechercher"><Icon name="search" /></Link>
            {user && <NotificationCenter />}
          </div>
        </div>

        <div style={{ marginTop: 14, maxWidth: 'min(58%, 300px)', minHeight: 108 }}>
          <p className="c-band__sub">{season.name} · semaine {week.number}</p>
          <h1 className="c-band__title" style={{ marginTop: 4 }}>{produceSentence(week.produce.slice(0, 3))}</h1>
        </div>

        <Link href={`/share-photo?produit=${week.challenge}`} className="c-challenge">
          <span className="c-challenge__art"><Produce id={week.challenge} size={36} /></span>
          <span style={{ flex: 1, minWidth: 0 }}>
            <span style={{ display: 'block', fontSize: 12, fontWeight: 600, color: 'var(--s-on-band)' }}>Défi de la semaine · +{RULES.xpChallenge} XP</span>
            <span style={{ display: 'block', marginTop: 2, fontSize: 15, fontWeight: 700 }}>Une recette avec {PRODUCE[week.challenge].de}</span>
          </span>
          <span style={{ fontSize: 12, fontWeight: 600, color: 'var(--s-on-band)', whiteSpace: 'nowrap' }}>
            {iDidIt ? 'Relevé' : done.length === 0 ? 'À lancer' : done.length === 1 ? '1 l’a fait' : `${done.length} l’ont fait`}
          </span>
        </Link>

        <div style={{ display: 'flex', alignItems: 'flex-end', gap: 14, marginTop: 14 }}>
          <div style={{ flex: 1 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 13, fontWeight: 600, color: 'var(--s-on-band)' }}>
              <span>Ton objectif de saison</span>
              <span style={{ color: '#FFFFFF', fontWeight: 800 }}>{data ? `${myDishes} / ${RULES.goalPersonal}` : ''}</span>
            </div>
            <Bar band value={myDishes} max={RULES.goalPersonal} label="Objectif de saison" />
          </div>
          <Link href="/share-photo" className="c-btn c-btn--white"><Icon name="camera" size={18} strokeWidth={2.2} />Publier</Link>
        </div>
      </Band>

      {user && data && data.ranking.length > 0 && <RankingRow ranking={data.ranking} user={user} />}

      <h2 className="c-h2" style={{ margin: '22px 16px 12px' }}>Au cercle cette semaine</h2>

      {user ? (
        <Feed user={user} dishOfWeekId={data?.dishOfWeek?.id}>
          <section style={{ margin: '22px 16px' }}>
            <SectionTitle produce={week.challenge} action={<Link className="c-link" href="/progression#produits">Les {week.produce.length}</Link>}>À cuisiner cette semaine</SectionTitle>
            <ul className="c-tiles" style={{ marginTop: 8 }}>
              {week.produce.slice(0, 4).map(id => <li key={id}><ProduceTile id={id} href={produceHref(id)} /></li>)}
            </ul>
          </section>
        </Feed>
      ) : <FeedSkeleton />}
    </div>
  )
}

export async function getServerSideProps() {
  try {
    const { getSeasonData } = await import('../lib/seasonServer')
    return { props: { initialSeason: await getSeasonData() } }
  } catch (error) {
    console.error('Accueil : saison indisponible', error)
    return { props: { initialSeason: null } }
  }
}
