import Head from 'next/head'
import Link from 'next/link'
import { Empty } from '../components/ui'

export default function NotFound() {
  return (
    <div className="c-page" style={{ padding: 16 }}>
      <Head><title>Page introuvable · COCO</title></Head>
      <Empty title="Rien dans cette assiette" action={<Link className="c-btn" href="/">Revenir à l’accueil</Link>}>Cette page n’existe pas, ou plus.</Empty>
    </div>
  )
}
