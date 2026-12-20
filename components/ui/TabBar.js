import Link from 'next/link'
import { useRouter } from 'next/router'
import Icon from './Icon'

const TABS = [
  { href: '/', label: 'Accueil', icon: 'home' },
  { href: '/explorer', label: 'Explorer', icon: 'compass' },
  { href: '/share-photo', label: 'Publier', publish: true },
  { href: '/progression', label: 'Saison', icon: 'leaf' },
  { href: '/profil', label: 'Profil', icon: 'user', also: ['/amis', '/mes-recettes'] }
]

export default function TabBar() {
  const { pathname } = useRouter()
  return (
    <nav className="c-tabbar" aria-label="Navigation principale">
      {TABS.map(tab => {
        if (tab.publish) {
          return (
            <Link key={tab.href} href={tab.href} className="c-tab c-tab--publish" aria-label="Publier un plat">
              <span className="c-tab__fab"><Icon name="plus" size={26} strokeWidth={2.4} /></span>
              {tab.label}
            </Link>
          )
        }
        const current = pathname === tab.href || tab.also?.includes(pathname)
        return (
          <Link key={tab.href} href={tab.href} className="c-tab" aria-current={current ? 'page' : undefined}>
            <span className="c-tab__ico"><Icon name={tab.icon} size={24} /></span>
            {tab.label}
          </Link>
        )
      })}
    </nav>
  )
}
