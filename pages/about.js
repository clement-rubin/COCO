import Head from 'next/head'
import Link from 'next/link'
import { useAuth } from '../components/AuthContext'
import { PageBand, SectionTitle, useSeason } from '../components/ui'
import { RULES } from '../lib/season'

export default function About() {
  const { user } = useAuth()
  const season = useSeason()
  return (
    <div className="c-page">
      <Head>
        <title>À propos · COCO</title>
        <meta name="description" content="COCO, c’est un cercle de proches qui se montrent ce qu’ils cuisinent, saison après saison." />
      </Head>
      <PageBand title="À propos de COCO" sub="Un cercle de proches qui cuisinent" back={user ? '/profil' : '/presentation'} />

      <section className="c-card c-pad c-stack c-prose">
        <p>COCO est né en 2024 d’une idée simple : la cuisine rapproche les gens. Plutôt que d’empiler des recettes, on se montre ce qu’on a vraiment cuisiné, entre amis et en famille.</p>
        <p>Une photo et un nom suffisent pour publier. Si un plat donne envie, on demande la recette dans les commentaires.</p>
      </section>

      <section className="c-section">
        <SectionTitle produce={season.week.produce[0]}>Les saisons</SectionTitle>
        <div className="c-card c-pad c-prose" style={{ marginTop: 12 }}>
          <p>Chaque saison dure trois mois et met en avant les fruits et légumes du moment. Cuisiner l’un d’eux rapporte le double d’XP.</p>
          <p>Chaque semaine, un produit devient le défi du cercle. {RULES.goalPersonal} plats publiés dans la saison débloquent son badge, et {RULES.goalCircle} plats à plusieurs remplissent l’objectif commun.</p>
          <p>À la fin de la saison, le classement est archivé puis repart à zéro. Ton niveau, tes trophées et tes plats restent.</p>
        </div>
      </section>

      <section className="c-section">
        <h2 className="c-h2">Ce qui compte ici</h2>
        <div className="c-card c-pad c-prose" style={{ marginTop: 12 }}>
          <p><b>La bienveillance.</b> On échange avec respect, quel que soit le niveau de chacun.</p>
          <p><b>L’envie d’apprendre.</b> Un plat raté se partage aussi : c’est souvent là qu’on apprend le plus.</p>
        </div>
        <Link href={user ? '/share-photo' : '/signup'} className="c-btn c-btn--lg c-btn--block" style={{ marginTop: 18 }}>{user ? 'Publier un plat' : 'Créer un compte'}</Link>
      </section>
    </div>
  )
}
