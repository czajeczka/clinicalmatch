import { Card } from '@/components/Card'
import { Button } from '@/components/Button'
import { CheckIcon, CloseIcon } from '@/components/icons'
import type { TrialMatch, Verdict } from '@/types'

// Verdict presentation. Colour is a secondary cue paired with the text label;
// "unlikely" is neutral grey (never red) per the brief.
const VERDICT: Record<Verdict, { label: string; color: string }> = {
  likely: { label: 'Likely', color: 'var(--color-verdict-likely)' },
  possibly: { label: 'Possibly', color: 'var(--color-verdict-possibly)' },
  unlikely: { label: 'Unlikely', color: 'var(--color-verdict-unlikely)' },
}

function VerdictBadge({ verdict }: { verdict: Verdict }) {
  const v = VERDICT[verdict]
  return (
    <span
      className="bg-text/5 inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-medium"
      style={{ color: v.color }}
    >
      <span
        className="h-1.5 w-1.5 rounded-full"
        style={{ backgroundColor: v.color }}
        aria-hidden
      />
      {v.label}
    </span>
  )
}

function CriteriaList({
  heading,
  items,
  tone,
}: {
  heading: string
  items: string[]
  tone: 'positive' | 'neutral'
}) {
  return (
    <div>
      <h4 className="text-text mb-1.5 text-sm font-semibold">{heading}</h4>
      <ul className="space-y-1.5">
        {items.map((item, i) => (
          <li key={i} className="flex items-start gap-2 text-sm">
            {tone === 'positive' ? (
              <CheckIcon className="text-success mt-0.5 h-4 w-4 shrink-0" />
            ) : (
              <CloseIcon className="text-text-muted mt-0.5 h-4 w-4 shrink-0" />
            )}
            <span className="text-text">{item}</span>
          </li>
        ))}
      </ul>
    </div>
  )
}

/** One recommended trial from the AI matcher: title, confidence %, verdict,
 *  explanation, matched / missing criteria, and a View Trial action. */
export function TrialMatchCard({
  match,
  onViewTrial,
}: {
  match: TrialMatch
  onViewTrial: (trialId: string) => void
}) {
  const color = VERDICT[match.verdict].color
  const pct = Math.round(match.probability)
  return (
    <Card className="space-y-3">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-text leading-snug font-medium">{match.title}</p>
          <p className="text-text-muted mt-0.5 text-sm">{match.headline}</p>
        </div>
        <div className="flex shrink-0 flex-col items-end gap-1">
          <span
            className="font-mono text-lg font-semibold"
            style={{ color }}
            aria-label={`${pct}% match confidence`}
          >
            {pct}%
          </span>
          <VerdictBadge verdict={match.verdict} />
        </div>
      </div>

      {match.explanation && (
        <p className="text-text-muted text-sm">{match.explanation}</p>
      )}

      {match.matches.length > 0 && (
        <CriteriaList
          heading="Matched criteria"
          items={match.matches}
          tone="positive"
        />
      )}
      {match.gaps.length > 0 && (
        <CriteriaList
          heading="Missing criteria"
          items={match.gaps}
          tone="neutral"
        />
      )}

      <Button
        variant="secondary"
        size="sm"
        onClick={() => onViewTrial(match.trialId)}
      >
        View Trial
      </Button>
    </Card>
  )
}
