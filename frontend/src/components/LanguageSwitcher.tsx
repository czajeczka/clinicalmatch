import { useTranslation } from 'react-i18next'
import { SUPPORTED_LANGUAGES } from '@/i18n'

interface LanguageSwitcherProps {
  /** Optional wrapper class so callers can place it in a header / settings row. */
  className?: string
  /** Hide the visible "Language" label (the select keeps an aria-label). */
  hideLabel?: boolean
}

/**
 * Language selector. Phase 1 lists only English, but it is driven entirely by
 * `SUPPORTED_LANGUAGES`, so enabling Phase 2 languages is a one-line change in
 * `src/i18n` (add the resource + uncomment the entry) — no edit here. Changing
 * the selection calls `i18n.changeLanguage`, which the detector persists to
 * localStorage.
 */
export function LanguageSwitcher({
  className,
  hideLabel = false,
}: LanguageSwitcherProps) {
  const { t, i18n } = useTranslation()
  const current =
    SUPPORTED_LANGUAGES.find((l) => l.code === i18n.resolvedLanguage)?.code ??
    SUPPORTED_LANGUAGES[0].code

  return (
    <label className={className}>
      {!hideLabel && (
        <span className="text-text-muted mr-2 text-sm">
          {t('language.label')}
        </span>
      )}
      <select
        aria-label={t('language.select')}
        value={current}
        onChange={(e) => void i18n.changeLanguage(e.target.value)}
        className="border-border bg-surface text-text rounded-[var(--radius-control)] border px-2 py-1 text-sm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-focus)]"
      >
        {SUPPORTED_LANGUAGES.map((lang) => (
          <option key={lang.code} value={lang.code}>
            {lang.nativeName}
          </option>
        ))}
      </select>
    </label>
  )
}
