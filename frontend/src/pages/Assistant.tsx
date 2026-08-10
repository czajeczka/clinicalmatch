import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useLocation, useNavigate } from 'react-router-dom'
import { Header } from '@/layout/Header'
import { Card, SectionTitle } from '@/components/Card'
import { Button } from '@/components/Button'
import { Input, Select } from '@/components/Field'
import { SegmentedControl } from '@/components/SegmentedControl'
import { DisclaimerNote } from '@/components/DisclaimerNote'
import { TrialMatchCard } from '@/components/TrialMatchCard'
import { useAsync } from '@/hooks/useAsync'
import { useAiAction } from '@/hooks/useAiAction'
import { useOnline } from '@/hooks/useOnline'
import { api } from '@/mock/mockApi'
import type { Gender } from '@/types'

type Tool = 'check' | 'ask'

export function Assistant() {
  const { t } = useTranslation()
  const location = useLocation()
  const preselectTrial = (location.state as { trialId?: string } | null)
    ?.trialId
  const online = useOnline()

  const [tool, setTool] = useState<Tool>('check')
  // GET /trials for the selector (api → backend)
  const { data: trials, loading: trialsLoading } = useAsync(
    () => api.getTrials(),
    []
  )

  return (
    <div>
      <Header title={t('nav.assistant')} />
      <div className="px-4 pt-4">
        <SegmentedControl
          ariaLabel={t('assistant.toolsAriaLabel')}
          value={tool}
          onChange={setTool}
          segments={[
            { value: 'check', label: t('assistant.eligibilityCheckTab') },
            { value: 'ask', label: t('assistant.askAboutTrialTab') },
          ]}
        />
      </div>

      <div className="px-4 py-4">
        {tool === 'check' ? (
          <SelfCheck online={online} />
        ) : (
          <AskTrial
            trials={trials ?? []}
            trialsLoading={trialsLoading}
            preselectTrial={preselectTrial}
            online={online}
          />
        )}
      </div>
    </div>
  )
}

interface ToolProps {
  trials: { id: string; title: string }[]
  trialsLoading: boolean
  preselectTrial?: string
  online: boolean
}

function SelfCheck({ online }: { online: boolean }) {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const [age, setAge] = useState('')
  const [gender, setGender] = useState<Gender | ''>('')
  const [condition, setCondition] = useState('')
  const [treatment, setTreatment] = useState('')
  // The recommendation engine: send the profile, get back the best-matching
  // trials (the AI decides which trials fit — the patient no longer picks one).
  const match = useAiAction(api.findMatchingTrials)

  const ageNum = Number(age)
  const missing: string[] = []
  if (!age || !Number.isFinite(ageNum) || ageNum <= 0)
    missing.push(t('assistant.missingAge'))
  if (!gender) missing.push(t('assistant.missingGender'))
  if (!condition.trim()) missing.push(t('assistant.missingCondition'))
  const canRun = missing.length === 0 && online

  const results = match.data?.matches ?? []

  return (
    <div className="space-y-4">
      <Card className="space-y-4">
        <p className="text-text-muted text-sm">
          {t('assistant.selfCheckIntro')}
        </p>
        <div className="grid grid-cols-2 gap-3">
          <Input
            label={t('assistant.ageLabel')}
            required
            type="number"
            inputMode="numeric"
            min={0}
            value={age}
            onChange={(e) => setAge(e.target.value)}
          />
          <Select
            label={t('assistant.genderLabel')}
            required
            value={gender}
            onChange={(e) => setGender(e.target.value as Gender)}
          >
            <option value="">{t('assistant.genderSelectPlaceholder')}</option>
            <option value="female">{t('assistant.genderFemale')}</option>
            <option value="male">{t('assistant.genderMale')}</option>
            <option value="other">{t('assistant.genderOther')}</option>
            <option value="prefer not to say">
              {t('assistant.genderPreferNotToSay')}
            </option>
          </Select>
        </div>
        <Input
          label={t('assistant.diagnosedConditionLabel')}
          required
          placeholder={t('assistant.diagnosedConditionPlaceholder')}
          value={condition}
          onChange={(e) => setCondition(e.target.value)}
        />
        <Input
          label={t('assistant.currentTreatmentLabel')}
          placeholder={t('common.optional')}
          value={treatment}
          onChange={(e) => setTreatment(e.target.value)}
        />

        {!canRun && (
          <p className="text-text-muted text-sm">
            {online
              ? t('assistant.addFieldsToFindMatches', {
                  fields: missing.join(', '),
                })
              : t('assistant.matchingUnavailableOffline')}
          </p>
        )}

        <Button
          fullWidth
          disabled={!canRun}
          loading={match.loading}
          loadingLabel={t('assistant.findingMatches')}
          onClick={() =>
            match.run({
              age: ageNum,
              gender: gender as Gender,
              diagnosedCondition: condition,
              currentTreatment: treatment || undefined,
            })
          }
        >
          {t('assistant.findMatchingTrials')}
        </Button>
      </Card>

      {match.error && (
        <Card>
          <p className="text-text text-sm">
            {t('assistant.matchErrorMessage')}
          </p>
        </Card>
      )}

      {match.data && !match.loading && (
        <div className="space-y-3" aria-live="polite">
          {results.length > 0 ? (
            <>
              <div className="flex items-baseline justify-between">
                <SectionTitle>{t('assistant.bestMatchesTitle')}</SectionTitle>
                <span className="text-text-muted font-mono text-xs uppercase">
                  {t('assistant.foundCount', { count: results.length })}
                </span>
              </div>
              {match.data.summary && (
                <p className="text-text-muted text-sm">{match.data.summary}</p>
              )}
              {results.map((m) => (
                <TrialMatchCard
                  key={m.trialId}
                  match={m}
                  onViewTrial={(id) => navigate(`/trials/${id}`)}
                />
              ))}
              <DisclaimerNote>
                {t('assistant.matchesDisclaimer')}
              </DisclaimerNote>
            </>
          ) : (
            <Card className="space-y-2">
              <p className="text-text font-medium">
                {t('assistant.noStrongMatchesTitle')}
              </p>
              <p className="text-text-muted text-sm">
                {match.data.summary || t('assistant.noStrongMatchesBody')}
              </p>
              <p className="text-text-muted text-sm">
                {t('assistant.browseAllTrialsHint')}
              </p>
            </Card>
          )}
        </div>
      )}
    </div>
  )
}

function AskTrial({
  trials,
  trialsLoading,
  preselectTrial,
  online,
}: ToolProps) {
  const { t } = useTranslation()
  const [trialId, setTrialId] = useState(preselectTrial ?? '')
  const [question, setQuestion] = useState('')
  const ask = useAiAction((id: string, q: string) => api.askTrial(id, q))
  const canAsk = !!trialId && !!question.trim() && online

  return (
    <div className="space-y-4">
      <Card className="space-y-4">
        <Select
          label={t('assistant.trialLabel')}
          required
          disabled={trialsLoading}
          value={trialId}
          onChange={(e) => setTrialId(e.target.value)}
        >
          <option value="">
            {trialsLoading
              ? t('assistant.loadingTrials')
              : t('assistant.chooseTrialPlaceholder')}
          </option>
          {trials.map((trial) => (
            <option key={trial.id} value={trial.id}>
              {trial.title}
            </option>
          ))}
        </Select>
        <Input
          label={t('assistant.yourQuestionLabel')}
          placeholder={t('assistant.yourQuestionPlaceholder')}
          value={question}
          onChange={(e) => setQuestion(e.target.value)}
        />
        <Button
          fullWidth
          disabled={!canAsk}
          loading={ask.loading}
          loadingLabel={t('assistant.readingStudy')}
          onClick={() => ask.run(trialId, question.trim())}
        >
          {t('assistant.askButton')}
        </Button>
        {!online && (
          <p className="text-text-muted text-sm">
            {t('common.unavailableOffline')}
          </p>
        )}
      </Card>

      {ask.error && (
        <Card>
          <p className="text-text text-sm">{t('assistant.askErrorMessage')}</p>
        </Card>
      )}

      {ask.data && !ask.loading && (
        <Card className="space-y-2" aria-live="polite">
          <p className="text-text text-sm">{ask.data.answer}</p>
          <p className="text-text-muted font-mono text-xs">
            {t('assistant.sourceLabel', { section: ask.data.citedSection })}
          </p>
          <DisclaimerNote>{ask.data.note}</DisclaimerNote>
        </Card>
      )}
    </div>
  )
}
