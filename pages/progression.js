import { useState } from 'react'
import Head from 'next/head'
import Link from 'next/link'
import { useAuth } from '../components/AuthContext'
import {
  Avatar, Band, Bar, ErrorNote, Icon, LevelCard, Produce, ProduceTile, SectionTitle, Segmented,
  plural, produceHref, useLevel, useSeason, useSeasonData
} from '../components/ui'
import { SeasonMedal, PodiumMedal, CircleMedal } from '../components/ui/Medals'
import { PRODUCE } from '../lib/produce'
import { RULES } from '../lib/season'
import { XP_SOURCES } from '../lib/level'

const capitalize = (text) => text.charAt(0).toUpperCase() + text.slice(1)

const nameList = (people, userId) => {
  const names = [...people].sort((a, b) => (b.user_id === userId) - (a.user_id === userId))
    .map(p => (p.user_id === userId ? 'Toi' : p.name))
  if (names.length > 3) return [`${names.slice(0, 2).join(', ')} et ${names.length - 2} autres`, true]
  if (names.length === 1) return [names[0], false]
  return [`${names.slice(0, -1).join(', ')} et ${names[names.length - 1]}`, true]
}

function ChallengeCard({ week, data, userId }) {
  const { participants } = data?.challenge || { participants: [] }
  const last = data?.dishOfWeek
  const solo = participants.length === 1 && participants[0].user_id === userId
  const [names, many] = participants.length ? nameList(participants, userId) : []
  return (
    <section className="c-card c-pad c-stack" id="defi">
      <div style={{ display: 'flex', gap: 14 }}>
        <span style={{ display: 'flex', flexShrink: 0, alignItems: 'center', justifyContent: 'center', width: 68, height: 68, borderRadius: 18, background: 'var(--s-tint-soft)' }}>
          <Produce id={week.challenge} size={54} />
        </span>
        <div style={{ flex: 1, minWidth: 0 }}>
          <p className="c-muted c-small" style={{ fontWeight: 600 }}>Défi de la semaine · fin dimanche</p>
          <h2 style={{ marginTop: 2, fontSize: 17, fontWeight: 800 }}>Une recette avec {PRODUCE[week.challenge].de}</h2>
          <p className="c-muted c-small" style={{ marginTop: 4 }}>+{RULES.xpChallenge} XP. Le plat du défi le plus aimé devient le plat de la semaine.</p>
          {participants.length > 0 ? (
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginTop: 10 }}>
              <span style={{ display: 'flex' }}>
                {participants.slice(0, 4).map((p, i) => (
                  <Avatar key={p.user_id} name={p.name} src={p.avatar_url} userId={p.user_id} me={p.user_id === userId} size={28} style={{ border: '2px solid #FFFFFF', boxSizing: 'border-box', marginLeft: i ? -8 : 0 }} />
                ))}
              </span>
              <span className="c-small" style={{ color: 'var(--ink-soft)' }}><b>{names}</b> {solo ? 'l’as' : many ? 'l’ont' : 'l’a'} relevé</span>
            </div>
          ) : (
            <Link className="c-btn c-btn--tint c-btn--sm" style={{ marginTop: 10 }} href={`/share-photo?produit=${week.challenge}`}>Ouvrir le bal</Link>
          )}
        </div>
      </div>
      {last && (
        <Link href={`/recipe/${last.id}`} style={{ display: 'flex', alignItems: 'center', gap: 10, minHeight: 52, marginTop: 14, marginBottom: -8, borderTop: '1px solid var(--s-divider)' }}>
          <Produce id={last.produce} size={30} style={{ flexShrink: 0 }} />
          <span className="c-small" style={{ flex: 1, minWidth: 0 }}>
            <span className="c-muted">Plat de la semaine dernière, par {last.author}</span>
            <b style={{ display: 'block', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{last.title}</b>
          </span>
          <Icon name="next" style={{ color: 'var(--muted)', flexShrink: 0 }} />
        </Link>
      )}
    </section>
  )
}

function Ranking({ rows, userId }) {
  return (
    <ol className="c-rank" style={{ marginTop: 10 }}>
      {rows.map((person, i) => {
        const me = person.user_id === userId
        return (
          <li key={person.user_id} aria-current={me ? 'true' : undefined}>
            <Link href={me ? '/profil' : `/profile/${person.user_id}`}>
              <span className="c-rank__pos">{i + 1}</span>
              <Avatar name={person.name} src={person.avatar_url} userId={person.user_id} me={me} />
              <span className="c-rank__name">{me ? 'Toi' : person.name}</span>
            </Link>
            <b>{person.count}</b>
          </li>
        )
      })}
    </ol>
  )
}

export default function Saison({ initialSeason }) {
  const { user, loading } = useAuth()
  const season = useSeason()
  const { week } = season
  const { data, error, retry } = useSeasonData(initialSeason)
  const { level } = useLevel(user?.id, data)
  const [scope, setScope] = useState('season')

  const mine = data?.ranking.find(r => r.user_id === user?.id)?.count || 0
  const reached = mine >= RULES.goalPersonal
  const circle = data?.circleTotal || 0
  const rows = (scope === 'season' ? data?.ranking : data?.monthRanking) || []
  const ranked = rows.some(r => r.user_id === user?.id)
  const position = (data?.ranking.findIndex(r => r.user_id === user?.id) ?? -1) + 1

  return (
    <div className="c-page">
      <Head>
        <title>{`${season.name} · Saison COCO`}</title>
        <meta name="description" content={`Saison ${season.de} sur COCO : défi de la semaine, produits du moment et classement du cercle.`} />
      </Head>

      <Band layout="season" under>
        <p className="c-band__sub" style={{ maxWidth: 200, marginTop: 6 }}>{season.number >= 1 ? `Saison ${season.number} · ` : ''}{season.dates}</p>
        <h1 className="c-band__title c-band__title--xl" style={{ marginTop: 4 }}>{season.name}</h1>
        <p className="c-band__text" style={{ marginTop: 4, maxWidth: 190 }}>
          Semaine {week.number} sur {week.total}. {season.daysLeft > 1 ? `Il reste ${season.daysLeft} jours` : 'C’est le dernier jour'} {reached ? 'pour garder le rythme.' : 'pour décrocher ton badge.'}
        </p>
      </Band>

      <section className="c-card c-pad c-over" aria-label="Ton objectif">
        {user || loading ? (
          <>
            <div className="c-head" style={{ alignItems: 'baseline' }}>
              <h2 className="c-h2" style={{ fontSize: 17 }}>Ton objectif {season.de}</h2>
              <span style={{ fontSize: 22, fontWeight: 800, whiteSpace: 'nowrap' }}>{mine} <span className="c-muted" style={{ fontSize: 14, fontWeight: 600 }}>/ {RULES.goalPersonal} plats</span></span>
            </div>
            <Bar value={mine} max={RULES.goalPersonal} label="Objectif de saison" />
            <div className="c-head" style={{ marginTop: 12 }}>
              <p className="c-muted" style={{ fontSize: 14 }}>
                {reached
                  ? `Badge ${season.name} décroché. Chaque plat compte encore pour le classement.`
                  : `${RULES.goalPersonal} plats d’ici fin ${season.endLabel} débloquent le badge ${season.name}.`}
              </p>
              <Link href="/share-photo" className="c-btn c-btn--sm">Publier un plat</Link>
            </div>
          </>
        ) : (
          <>
            <h2 className="c-h2" style={{ fontSize: 17 }}>Joue la saison avec ton cercle</h2>
            <p className="c-muted" style={{ marginTop: 6, fontSize: 14 }}>Connecte-toi pour suivre ton objectif, ton niveau et ta place au classement.</p>
            <div style={{ display: 'flex', gap: 10, marginTop: 14 }}>
              <Link href="/login?redirect=%2Fprogression" className="c-btn c-btn--sm">Se connecter</Link>
              <Link href="/signup" className="c-btn c-btn--plain c-btn--sm">Créer un compte</Link>
            </div>
          </>
        )}
      </section>

      {error && <ErrorNote style={{ margin: '14px 16px 0' }} onRetry={retry}>Le classement n’a pas pu se charger.</ErrorNote>}

      <ChallengeCard week={week} data={data} userId={user?.id} />

      <section className="c-section" id="produits">
        <SectionTitle produce={week.produce[1]} action={<span className="c-xp">XP ×2</span>}>Produits du moment</SectionTitle>
        <ul className="c-tiles" style={{ marginTop: 12 }}>
          {week.produce.map(id => <li key={id}><ProduceTile id={id} href={produceHref(id)} /></li>)}
        </ul>
      </section>

      <section className="c-card c-section" id="classement" style={{ padding: '14px 16px 4px' }}>
        <div className="c-head">
          <h2 className="c-h2">Classement du cercle</h2>
          <span className="c-muted" style={{ fontSize: 12, fontWeight: 600 }}>Plats publiés</span>
        </div>
        <Segmented
          label="Période du classement" style={{ marginTop: 12 }} value={scope} onChange={setScope}
          options={[{ value: 'season', label: 'Saison' }, { value: 'month', label: capitalize(season.monthLabel) }]}
        />
        {!data && !error && <div className="c-skel" style={{ height: 162, margin: '12px 0' }} />}
        <Ranking rows={rows} userId={user?.id} />
        {data && user && !ranked && (
          <p className="c-muted" style={{ padding: '14px 0', borderTop: '1px solid var(--s-divider)', fontSize: 14 }}>
            {rows.length ? 'Tu n’es pas encore au classement : un plat suffit pour y entrer.' : 'Personne n’a encore publié. Le premier plat prend la tête.'}
          </p>
        )}
      </section>

      <section className="c-section">
        <h2 className="c-h2">À gagner {season.thisSeason}</h2>
        <ul style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: 8, marginTop: 12 }}>
          {[
            { medal: <SeasonMedal produce={season.produce} dim={!reached} />, title: `Badge ${season.name}`, text: reached ? 'Décroché' : `${mine} / ${RULES.goalPersonal} plats` },
            { medal: <PodiumMedal />, title: 'Podium', text: position > 0 && position <= 3 ? `Tu es ${position === 1 ? '1er rang' : `${position}e`}` : 'Top 3 de saison' },
            { medal: <CircleMedal />, title: 'Cercle', text: circle >= RULES.goalCircle ? 'Objectif atteint' : `${circle} / ${RULES.goalCircle} ensemble` }
          ].map(reward => (
            <li key={reward.title} className="c-card" style={{ padding: '12px 8px', textAlign: 'center' }}>
              {reward.medal}
              <p style={{ marginTop: 6, fontSize: 14, fontWeight: 800 }}>{reward.title}</p>
              <p className="c-muted" style={{ marginTop: 2, fontSize: 12 }}>{reward.text}</p>
            </li>
          ))}
        </ul>
      </section>

      {user && <div style={{ marginTop: 26 }}><LevelCard level={level} /></div>}

      <details className="c-card c-stack c-details">
        <summary>Comment gagner de l’XP<Icon name="down" /></summary>
        <dl className="c-xplist">
          <div><dt>Un plat publié</dt><dd>+{RULES.xpDish}</dd></div>
          <div><dt>Avec un produit du moment</dt><dd>×2</dd></div>
          <div><dt>Avec le produit du défi</dt><dd>+{RULES.xpChallenge}</dd></div>
          <div><dt>Un ami dans ton cercle</dt><dd>+{XP_SOURCES.friend}</dd></div>
          <div><dt>Chaque % de profil rempli</dt><dd>+{XP_SOURCES.profilePercent}</dd></div>
          <div><dt>Un trophée</dt><dd>selon sa rareté</dd></div>
        </dl>
      </details>

      {data?.archives.length > 0 && (
        <section className="c-card c-stack" style={{ padding: '14px 16px 6px' }}>
          <h2 className="c-h3">Archives</h2>
          {data.archives.map(archive => (
            <details key={archive.label} className="c-details c-details--row">
              <summary>
                <span style={{ display: 'flex', flexShrink: 0, alignItems: 'center', justifyContent: 'center', width: 44, height: 44, borderRadius: 12, background: 'var(--s-tint-soft)' }}><Produce id={archive.produce} size={34} /></span>
                <span style={{ flex: 1, minWidth: 0 }}>
                  <span style={{ display: 'block', fontSize: 15, fontWeight: 700 }}>{archive.label}</span>
                  <span className="c-muted c-small" style={{ display: 'block', marginTop: 2, fontWeight: 400 }}>
                    {archive.ranking.slice(0, 3).map((p, i) => `${i + 1}. ${p.name} ${p.count}`).join(' · ') || 'Aucun plat'}
                  </span>
                </span>
                <Icon name="down" />
              </summary>
              <Ranking rows={archive.ranking} userId={user?.id} />
              <p className="c-muted c-small" style={{ padding: '10px 0', borderTop: '1px solid var(--s-divider)' }}>{plural(archive.ranking.reduce((sum, p) => sum + p.count, 0), 'plat')} en tout.</p>
            </details>
          ))}
        </section>
      )}
    </div>
  )
}

export async function getServerSideProps() {
  try {
    const { getSeasonData } = await import('../lib/seasonServer')
    return { props: { initialSeason: await getSeasonData() } }
  } catch (error) {
    console.error('Saison indisponible', error)
    return { props: { initialSeason: null } }
  }
}
