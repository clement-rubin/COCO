import { useEffect } from 'react'
import Head from 'next/head'
import Link from 'next/link'
import { useRouter } from 'next/router'
import { useAuth } from '../components/AuthContext'
import { Band, GridPhoto, Icon, Produce, ProduceTile, SectionTitle, produceHref, useSeason } from '../components/ui'
import { PRODUCE } from '../lib/produce'
import { RULES } from '../lib/season'

const count = (n) => new Intl.NumberFormat('fr-FR').format(n)

export default function Presentation({ dishes, counts }) {
  const { user, loading } = useAuth()
  const router = useRouter()
  const season = useSeason()
  const { week } = season

  useEffect(() => {
    if (!loading && user) router.replace('/')
  }, [loading, user, router])

  return (
    <div className="c-page">
      <Head>
        <title>COCO · Cuisine de saison avec ton cercle</title>
        <meta name="description" content="Publie tes plats en photo, relève le défi de la semaine et cuisine de saison avec ta famille et tes amis." />
        <meta property="og:title" content="COCO · Cuisine de saison avec ton cercle" />
      </Head>

      <Band layout="tall" under>
        <div className="c-band__bar">
          <span className="c-wordmark">COCO<Produce id={week.produce[1]} size={18} style={{ marginTop: 4 }} /></span>
        </div>
        <div style={{ maxWidth: 'min(60%, 340px)', minHeight: 190, marginTop: 34 }}>
          <h1 className="c-band__title c-band__title--xl" style={{ textWrap: 'balance' }}>Cuisine de saison avec ton cercle</h1>
          <p className="c-band__text" style={{ marginTop: 10 }}>Une photo, un nom, et ta famille sait ce que tu as mijoté.</p>
        </div>
      </Band>

      <section className="c-card c-over" style={{ display: 'grid', gap: 10, padding: 16 }}>
        <Link href="/signup" className="c-btn c-btn--lg">Créer un compte</Link>
        <Link href="/login" className="c-btn c-btn--plain">J’ai déjà un compte</Link>
      </section>

      <section className="c-section">
        <SectionTitle produce={week.produce[1]}>En ce moment : {season.name.toLowerCase()}</SectionTitle>
        <ul className="c-tiles" style={{ marginTop: 12 }}>
          {week.produce.slice(0, 4).map(id => <li key={id}><ProduceTile id={id} href={produceHref(id)} /></li>)}
        </ul>
        <div className="c-bonus" style={{ margin: '12px 0 0' }}>
          <span><Produce id={week.challenge} size={36} /></span>
          <p><b>Une recette avec {PRODUCE[week.challenge].de}</b>C’est le défi de la semaine : +{RULES.xpChallenge} XP pour chaque plat qui le relève.</p>
        </div>
      </section>

      {dishes.length > 0 && (
        <section className="c-section">
          <SectionTitle action={<Link className="c-link" href="/explorer">Explorer</Link>}>Sorti des cuisines</SectionTitle>
          <div className="c-grid" style={{ marginTop: 12 }}>{dishes.map(dish => <GridPhoto key={dish.id} recipe={dish} by={dish.author} />)}</div>
          {counts && <p className="c-muted c-small" style={{ marginTop: 12 }}>{count(counts.recipes)} plats publiés par {count(counts.cooks)} personnes.</p>}
        </section>
      )}

      <section className="c-section">
        <h2 className="c-h2">Comment ça marche</h2>
        <ul className="c-card c-how" style={{ marginTop: 12 }}>
          <li><Icon name="camera" /><p><b>Publie en deux gestes</b>Une photo et un nom suffisent. Ajoute les ingrédients et les étapes quand tu veux partager la recette.</p></li>
          <li><Icon name="leaf" /><p><b>Suis la saison</b>Un plat avec un produit du moment rapporte le double d’XP. {RULES.goalPersonal} plats dans la saison débloquent le badge {season.name}.</p></li>
          <li><Icon name="users" /><p><b>Joue avec tes proches</b>J’aime, commentaires et classement de saison. Il repart à zéro tous les trois mois, ton niveau jamais.</p></li>
        </ul>
        <Link href="/signup" className="c-btn c-btn--lg c-btn--block" style={{ marginTop: 18 }}>Créer un compte</Link>
        <p style={{ marginTop: 6, textAlign: 'center' }}><Link href="/about" className="c-link">À propos de COCO</Link></p>
      </section>
    </div>
  )
}

export async function getServerSideProps({ res }) {
  res.setHeader('Cache-Control', 'public, s-maxage=300, stale-while-revalidate=600')
  try {
    const { supabase } = await import('../lib/supabase')
    const [dishes, recipes, cooks] = await Promise.all([
      supabase.from('recipes').select('id, title, author, image, ingredients, created_at').like('image', 'http%').order('created_at', { ascending: false }).limit(6),
      supabase.from('recipes').select('id', { count: 'exact', head: true }),
      supabase.from('profiles').select('id', { count: 'exact', head: true })
    ])
    return {
      props: {
        dishes: dishes.data || [],
        counts: recipes.error || cooks.error ? null : { recipes: recipes.count, cooks: cooks.count }
      }
    }
  } catch (error) {
    console.error('Présentation : données indisponibles', error)
    return { props: { dishes: [], counts: null } }
  }
}
