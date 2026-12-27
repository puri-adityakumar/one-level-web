'use client'
import { usePathname } from 'next/navigation'

export default function Nav() {
  const path = usePathname()
  return (
    <nav aria-label="Main">
      {[
        ['/', 'Overview'],
        ['/leaderboard/', 'Leaderboard'],
        ['/how-it-works/', 'How it works'],
      ].map(([url, label]) => (
        <a
          key={url}
          href={url}
          aria-current={path === url || path + '/' === url ? 'page' : undefined}
        >
          {label}
        </a>
      ))}
    </nav>
  )
}
