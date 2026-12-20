import { Html, Head, Main, NextScript } from 'next/document'
import { getSeason } from '../lib/season'

// Les pages statiques gardent la saison du jour où elles ont été générées : ce
// script la recalcule (heure de Paris) avant le premier affichage, pour que la
// couleur change bien le 1er du mois sans redéploiement.
const seasonScript = `try{var m=+new Intl.DateTimeFormat('en-US',{timeZone:'Europe/Paris',month:'numeric'}).format(new Date());document.documentElement.dataset.season=['hiver','printemps','ete','automne'][Math.floor(m%12/3)]}catch(e){}`

export default function Document() {
  const now = new Date()
  return (
    <Html lang="fr" data-season={getSeason(now).key} data-rendered-at={now.toISOString()}>
      <Head>
        <link rel="icon" href="/favicon.ico" />
        <link rel="preload" href="/produce.svg" as="image" type="image/svg+xml" />
      </Head>
      <body>
        <script dangerouslySetInnerHTML={{ __html: seasonScript }} />
        <Main />
        <NextScript />
      </body>
    </Html>
  )
}
