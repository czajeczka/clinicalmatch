import { useId, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { cn } from '@/lib/cn'
import { SearchIcon, PlusIcon } from '@/components/icons'
import {
  searchConditions,
  isKnownCondition,
  type ConditionMatch,
} from '@/lib/conditions'

interface ConditionComboboxProps {
  /** Conditions already chosen — excluded from suggestions. */
  selected: string[]
  /** Called with the chosen condition (a vocabulary match or a custom value). */
  onSelect: (condition: string) => void
  placeholder?: string
}

/**
 * Accessible, searchable condition selector (WAI-ARIA combobox pattern). As the
 * user types it shows ranked matches from the bundled medical-condition
 * vocabulary (`lib/conditions`) in a scrollable dropdown with the matched span
 * highlighted; if nothing matches exactly the typed text can be added as a
 * custom condition. Full keyboard support: ↑/↓ move, Enter picks, Esc closes.
 * Selecting clears the input and keeps focus so several can be added in a row.
 */
export function ConditionCombobox({
  selected,
  onSelect,
  placeholder,
}: ConditionComboboxProps) {
  const { t } = useTranslation()
  const effectivePlaceholder =
    placeholder ?? t('conditionCombobox.searchPlaceholder')
  const [query, setQuery] = useState('')
  const [open, setOpen] = useState(false)
  const [active, setActive] = useState(-1)
  const inputRef = useRef<HTMLInputElement>(null)
  const blurTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const listId = useId()

  const selectedLower = useMemo(
    () => new Set(selected.map((s) => s.toLowerCase())),
    [selected]
  )

  const matches = useMemo<ConditionMatch[]>(
    () =>
      searchConditions(query).filter(
        (m) => !selectedLower.has(m.value.toLowerCase())
      ),
    [query, selectedLower]
  )

  const trimmed = query.trim()
  // Offer a custom value only when it's non-trivial, not already an exact
  // vocabulary entry, and not already chosen.
  const showCustom =
    trimmed.length >= 2 &&
    !isKnownCondition(trimmed) &&
    !selectedLower.has(trimmed.toLowerCase())

  // Flat list of pickable rows (vocabulary matches, then the custom option).
  const options = useMemo<Array<{ value: string; custom: boolean }>>(() => {
    const rows = matches.map((m) => ({ value: m.value, custom: false }))
    if (showCustom) rows.push({ value: trimmed, custom: true })
    return rows
  }, [matches, showCustom, trimmed])

  const showList = open && options.length > 0

  function pick(value: string) {
    onSelect(value)
    setQuery('')
    setActive(-1)
    setOpen(false)
    inputRef.current?.focus()
  }

  function onKeyDown(e: React.KeyboardEvent<HTMLInputElement>) {
    if (e.key === 'ArrowDown') {
      e.preventDefault()
      setOpen(true)
      setActive((a) => Math.min(a + 1, options.length - 1))
    } else if (e.key === 'ArrowUp') {
      e.preventDefault()
      setActive((a) => Math.max(a - 1, 0))
    } else if (e.key === 'Enter') {
      if (showList && active >= 0) {
        e.preventDefault()
        pick(options[active].value)
      } else if (showCustom) {
        // Enter with nothing highlighted commits the typed custom value.
        e.preventDefault()
        pick(trimmed)
      }
    } else if (e.key === 'Escape') {
      e.preventDefault()
      setOpen(false)
      setActive(-1)
    }
  }

  return (
    <div className="relative">
      <SearchIcon
        className="text-text-muted pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2"
        aria-hidden
      />
      <input
        ref={inputRef}
        type="text"
        role="combobox"
        aria-expanded={showList}
        aria-controls={listId}
        aria-autocomplete="list"
        aria-activedescendant={
          active >= 0 ? `${listId}-opt-${active}` : undefined
        }
        aria-label={t('conditionCombobox.inputAriaLabel')}
        placeholder={effectivePlaceholder}
        value={query}
        onChange={(e) => {
          setQuery(e.target.value)
          setOpen(true)
          setActive(-1)
        }}
        onFocus={() => setOpen(true)}
        onBlur={() => {
          blurTimer.current = setTimeout(() => setOpen(false), 120)
        }}
        onKeyDown={onKeyDown}
        className={
          'border-border bg-surface text-text placeholder:text-text-muted/70 ' +
          'w-full rounded-[var(--radius-control)] border py-2.5 pr-3 pl-9 text-[15px] ' +
          'transition-colors focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--color-focus)]'
        }
      />
      {showList && (
        <ul
          id={listId}
          role="listbox"
          aria-label={t('conditionCombobox.listboxAriaLabel')}
          className="border-border bg-surface animate-fade-in absolute z-30 mt-1 max-h-64 w-full overflow-auto rounded-[var(--radius-control)] border py-1 shadow-[var(--shadow-pop)]"
        >
          {options.map((o, i) => (
            <li
              key={(o.custom ? 'custom:' : 'known:') + o.value}
              id={`${listId}-opt-${i}`}
              role="option"
              aria-selected={i === active}
              onMouseDown={(e) => e.preventDefault()}
              onMouseEnter={() => setActive(i)}
              onClick={() => pick(o.value)}
              className={cn(
                'flex cursor-pointer items-center gap-2 px-3 py-2 text-sm',
                i === active ? 'bg-primary/10 text-text' : 'text-text'
              )}
            >
              {o.custom ? (
                <>
                  <PlusIcon className="text-primary h-4 w-4 shrink-0" />
                  <span className="truncate">
                    {t('conditionCombobox.useCustom', { value: o.value })}
                    <span className="text-text-muted ml-1">
                      {t('conditionCombobox.customConditionHint')}
                    </span>
                  </span>
                </>
              ) : (
                <span className="truncate">
                  <Highlight text={o.value} query={trimmed} />
                </span>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

/** Renders `text` with the first case-insensitive occurrence of `query` bold. */
function Highlight({ text, query }: { text: string; query: string }) {
  const q = query.trim().toLowerCase()
  const idx = q ? text.toLowerCase().indexOf(q) : -1
  if (idx < 0) return <>{text}</>
  return (
    <>
      {text.slice(0, idx)}
      <mark className="text-primary bg-transparent font-semibold">
        {text.slice(idx, idx + q.length)}
      </mark>
      {text.slice(idx + q.length)}
    </>
  )
}
