import Link from 'next/link'
import { BookOpenText, Map as MapIcon } from 'lucide-react'

const TABS = [
  { id: 'mapping', label: 'Mapping', href: '/terminal/mapping', icon: MapIcon },
  { id: 'jurnal', label: 'Jurnal setup', href: '/terminal/jurnal', icon: BookOpenText },
] as const

/** Tab menu di bawah header Mapping / Jurnal. Jurnal khusus admin. */
export function TerminalTabs({ active, isAdmin }: { active: (typeof TABS)[number]['id']; isAdmin: boolean }) {
  if (!isAdmin) return null
  return (
    <nav aria-label="Menu Mapping" className="mx-auto flex max-w-[1500px] gap-1 px-4 sm:px-6">
      {TABS.map(({ id, label, href, icon: Icon }) => {
        const on = id === active
        return (
          <Link key={id} href={href} aria-current={on ? 'page' : undefined}
            className={`-mb-px flex min-h-10 items-center gap-1.5 border-b-2 px-3 text-[13px] font-semibold transition-colors ${on ? 'border-primary text-white' : 'border-transparent text-white/50 hover:text-white/85'}`}>
            <Icon size={14} aria-hidden="true" className={on ? 'text-primary' : ''} />{label}
          </Link>
        )
      })}
    </nav>
  )
}
