import { NavLink } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { cn } from '@/lib/cn'
import {
  HomeIcon,
  SearchIcon,
  UsersIcon,
  SparkIcon,
  UserIcon,
  ShieldIcon,
} from '@/components/icons'
import { useApp } from '@/store/store'
import type { ComponentType, SVGProps } from 'react'

interface Tab {
  to: string
  labelKey: string
  Icon: ComponentType<SVGProps<SVGSVGElement>>
  end?: boolean
}

const TABS: Tab[] = [
  { to: '/', labelKey: 'nav.home', Icon: HomeIcon, end: true },
  { to: '/trials', labelKey: 'nav.trials', Icon: SearchIcon },
  { to: '/support', labelKey: 'nav.support', Icon: UsersIcon },
  { to: '/assistant', labelKey: 'nav.assistant', Icon: SparkIcon },
  { to: '/profile', labelKey: 'nav.profile', Icon: UserIcon },
]

const ADMIN_TAB: Tab = { to: '/admin', labelKey: 'nav.admin', Icon: ShieldIcon }

/**
 * Primary five-tab navigation. A bottom bar on mobile; becomes a left rail on
 * large screens (see assignment § Responsiveness) while keeping the same five
 * destinations.
 */
export function BottomNav() {
  const { isAdmin } = useApp()
  const { t } = useTranslation()
  const tabs = isAdmin ? [...TABS, ADMIN_TAB] : TABS
  return (
    <nav
      aria-label={t('nav.primary')}
      className={cn(
        'border-border bg-surface/95 z-30 border-t backdrop-blur-md',
        // mobile: fixed bottom bar
        'fixed inset-x-0 bottom-0 flex',
        // desktop: static left rail
        'lg:static lg:h-full lg:w-60 lg:flex-col lg:border-t-0 lg:border-r lg:pt-4'
      )}
      style={{ paddingBottom: 'env(safe-area-inset-bottom)' }}
    >
      {tabs.map(({ to, labelKey, Icon, end }) => (
        <NavLink
          key={to}
          to={to}
          end={end}
          className={({ isActive }) =>
            cn(
              'flex flex-1 flex-col items-center gap-0.5 py-2 text-[11px] font-medium transition-colors',
              'focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-[var(--color-focus)]',
              'lg:flex-none lg:flex-row lg:gap-3 lg:px-6 lg:py-3 lg:text-[15px]',
              isActive ? 'text-primary' : 'text-text-muted hover:text-text'
            )
          }
        >
          <Icon className="h-6 w-6" />
          <span>{t(labelKey)}</span>
        </NavLink>
      ))}
    </nav>
  )
}
