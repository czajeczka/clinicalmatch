import { useTranslation } from 'react-i18next'
import { Button } from './Button'

/** Calm inline error with a retry, used by data-driven list screens. */
export function ErrorRetry({
  message,
  onRetry,
}: {
  message?: string
  onRetry: () => void
}) {
  const { t } = useTranslation()
  return (
    <div className="border-border bg-surface rounded-[var(--radius-card)] border p-6 text-center">
      <p className="text-text text-sm">{message ?? t('errors.generic')}</p>
      <Button variant="secondary" size="sm" className="mt-3" onClick={onRetry}>
        {t('errors.retry')}
      </Button>
    </div>
  )
}
