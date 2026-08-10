import { useNavigate } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { Button } from '@/components/Button'
import {
  LogoMark,
  SearchIcon,
  SparkIcon,
  UsersIcon,
  ShieldIcon,
} from '@/components/icons'
import { useApp } from '@/store/store'
import type { CSSProperties, ReactNode } from 'react'

/**
 * Public landing page — the marketing entry point before the device-based
 * onboarding. No login; the CTA leads into onboarding (or straight into the app
 * for a returning device). Purely presentational: no backend/API changes.
 */
export function Landing() {
  const navigate = useNavigate()
  const { t } = useTranslation()
  const { user } = useApp()
  const primaryHref = user ? '/' : '/onboarding'
  const primaryLabel = user
    ? t('landing.openClinicalMatch')
    : t('landing.getStartedFree')

  return (
    <div className="text-text min-h-full">
      {/* Hero */}
      <header
        className="relative overflow-hidden"
        style={{
          background:
            'radial-gradient(60rem 40rem at 50% -10%, color-mix(in oklab, var(--color-primary) 14%, transparent), transparent 70%),' +
            'radial-gradient(40rem 30rem at 85% 10%, color-mix(in oklab, var(--color-secondary) 12%, transparent), transparent 70%)',
        }}
      >
        <nav className="mx-auto flex max-w-6xl items-center justify-between px-5 py-5">
          <div className="flex items-center gap-2">
            <LogoMark className="text-primary h-7 w-7" />
            <span className="font-display text-text text-lg font-semibold">
              {t('common.appName')}
            </span>
          </div>
          <Button
            size="sm"
            variant="ghost"
            onClick={() => navigate(primaryHref)}
          >
            {user ? t('landing.openApp') : t('landing.getStarted')}
          </Button>
        </nav>

        <div className="mx-auto max-w-3xl px-5 pt-10 pb-20 text-center sm:pt-16 sm:pb-28">
          <span
            className="animate-fade-up border-border bg-surface/70 text-text-muted inline-flex items-center gap-2 rounded-full border px-3 py-1 text-xs font-medium backdrop-blur"
            style={{ '--cm-delay': '0ms' } as CSSProperties}
          >
            <span className="bg-accent h-1.5 w-1.5 rounded-full" aria-hidden />
            {t('landing.hero.badge')}
          </span>

          <h1
            className="animate-fade-up cm-delay font-display text-text mt-6 text-4xl leading-[1.05] font-semibold tracking-tight text-balance sm:text-6xl"
            style={{ '--cm-delay': '60ms' } as CSSProperties}
          >
            {t('landing.hero.titleLead')}
            <span className="text-primary"> {t('landing.hero.titleHighlight')}</span>
          </h1>

          <p
            className="animate-fade-up cm-delay text-text-muted mx-auto mt-5 max-w-xl text-lg leading-relaxed text-pretty"
            style={{ '--cm-delay': '120ms' } as CSSProperties}
          >
            {t('landing.hero.subtitle')}
          </p>

          <div
            className="animate-fade-up cm-delay mt-8 flex flex-col items-center justify-center gap-3 sm:flex-row"
            style={{ '--cm-delay': '180ms' } as CSSProperties}
          >
            <Button
              size="md"
              className="px-6"
              onClick={() => navigate(primaryHref)}
            >
              {primaryLabel}
            </Button>
            <a
              href="#how-it-works"
              className="text-primary rounded-sm px-2 py-2 text-sm font-medium underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-focus)]"
            >
              {t('landing.seeHowItWorks')}
            </a>
          </div>

          <p
            className="animate-fade-up cm-delay text-text-muted mx-auto mt-8 flex max-w-md items-center justify-center gap-1.5 text-xs leading-relaxed"
            style={{ '--cm-delay': '240ms' } as CSSProperties}
          >
            <ShieldIcon className="h-3.5 w-3.5 shrink-0" />
            {t('landing.hero.safetyNote')}
          </p>
        </div>
      </header>

      {/* Pillars */}
      <section
        id="how-it-works"
        className="mx-auto max-w-5xl scroll-mt-8 px-5 py-14"
      >
        <div className="grid gap-4 sm:grid-cols-3">
          <Pillar
            icon={<SearchIcon className="h-5 w-5" />}
            title={t('landing.pillars.discover.title')}
            body={t('landing.pillars.discover.body')}
          />
          <Pillar
            icon={<SparkIcon className="h-5 w-5" />}
            title={t('landing.pillars.understand.title')}
            body={t('landing.pillars.understand.body')}
          />
          <Pillar
            icon={<UsersIcon className="h-5 w-5" />}
            title={t('landing.pillars.belong.title')}
            body={t('landing.pillars.belong.body')}
          />
        </div>

        <div className="mt-12 text-center">
          <Button className="px-6" onClick={() => navigate(primaryHref)}>
            {primaryLabel}
          </Button>
        </div>
      </section>

      <footer className="border-border text-text-muted border-t px-5 py-8 text-center text-xs">
        <p>{t('landing.footer')}</p>
      </footer>
    </div>
  )
}

function Pillar({
  icon,
  title,
  body,
}: {
  icon: ReactNode
  title: string
  body: string
}) {
  return (
    <div className="border-border bg-surface rounded-[var(--radius-card)] border p-5 shadow-[var(--shadow-card)] transition-shadow hover:shadow-[var(--shadow-pop)]">
      <div className="bg-primary/10 text-primary grid h-10 w-10 place-items-center rounded-[12px]">
        {icon}
      </div>
      <h3 className="font-display text-text mt-4 text-lg font-semibold">
        {title}
      </h3>
      <p className="text-text-muted mt-1.5 text-sm leading-relaxed">{body}</p>
    </div>
  )
}
