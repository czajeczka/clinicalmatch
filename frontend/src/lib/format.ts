import i18n from '@/i18n'

// Human-friendly relative time, e.g. "3 days ago". Falls back to a date.
// Not a React component, so it uses the standalone i18next `t` (the app-wide
// instance) rather than the useTranslation() hook.
export function timeAgo(iso: string, now: number = Date.now()): string {
  const then = new Date(iso).getTime()
  const seconds = Math.round((now - then) / 1000)
  if (Number.isNaN(seconds)) return ''
  if (seconds < 60) return i18n.t('time.justNow')
  const minutes = Math.round(seconds / 60)
  if (minutes < 60) return i18n.t('time.minutesAgo', { count: minutes })
  const hours = Math.round(minutes / 60)
  if (hours < 24) return i18n.t('time.hoursAgo', { count: hours })
  const days = Math.round(hours / 24)
  if (days < 7) return i18n.t('time.daysAgo', { count: days })
  return new Date(iso).toLocaleDateString(i18n.resolvedLanguage, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  })
}

export function statusLabel(status: string): string {
  return status.charAt(0).toUpperCase() + status.slice(1)
}
