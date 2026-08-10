import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useNavigate } from 'react-router-dom'
import { Button } from '@/components/Button'
import { Input } from '@/components/Field'
import { ConditionCombobox } from '@/components/ConditionCombobox'
import { LogoMark, CloseIcon } from '@/components/icons'
import { createUser } from '@/lib/identity'
import { useApp } from '@/store/store'
import { api } from '@/mock/mockApi'

/**
 * First-run flow. Creates a device-based anonymous identity (no login).
 * Two light steps: who you are, then what you care about.
 */
export function Onboarding() {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const { setUser } = useApp()
  const [step, setStep] = useState(0)
  const [name, setName] = useState('')
  const [age, setAge] = useState('')
  const [city, setCity] = useState('')
  const [interests, setInterests] = useState<string[]>([])

  const ageNum = age.trim() === '' ? undefined : Number(age)
  // Backend accepts a positive integer only; mirror that so the fire-and-forget
  // POST /users doesn't silently 400 on a decimal/negative age.
  const ageValid =
    ageNum === undefined ||
    (Number.isInteger(ageNum) && ageNum > 0 && ageNum < 130)
  const nameValid = name.trim().length > 0

  function finish(withInterests: string[]) {
    const user = createUser({
      display_name: name,
      age: ageValid ? ageNum : undefined,
      city,
      interests: withInterests,
    })
    setUser(user)
    // Persist the device identity to the backend so posts resolve author_name.
    // Fire-and-forget: onboarding shouldn't block on the network.
    void api
      .upsertUser({
        id: user.id,
        display_name: user.display_name,
        age: user.age,
        city: user.city,
        interests: user.interests,
      })
      .catch(() => {})
    navigate('/', { replace: true })
  }

  function addInterest(condition: string) {
    const value = condition.trim()
    if (!value) return
    setInterests((prev) =>
      prev.some((x) => x.toLowerCase() === value.toLowerCase())
        ? prev
        : [...prev, value]
    )
  }

  function removeInterest(condition: string) {
    setInterests((prev) => prev.filter((x) => x !== condition))
  }

  return (
    <div className="mx-auto flex min-h-full max-w-md flex-col px-5 py-10">
      <div className="mb-8 flex items-center gap-2">
        <LogoMark className="h-8 w-8" />
        <span className="font-display text-primary text-xl font-semibold">
          ClinicalMatch
        </span>
      </div>

      {/* progress */}
      <div className="mb-6 flex gap-1.5" aria-hidden>
        {[0, 1].map((i) => (
          <span
            key={i}
            className={
              'h-1.5 flex-1 rounded-full ' +
              (i <= step ? 'bg-accent' : 'bg-text/10')
            }
          />
        ))}
      </div>

      {step === 0 && (
        <div className="flex flex-1 flex-col">
          <h1 className="font-display text-text text-2xl font-semibold">
            {t('onboarding.welcomeTitle')}
          </h1>
          <p className="text-text-muted mt-1 mb-6 text-sm">
            {t('onboarding.welcomeSubtitle')}
          </p>
          <div className="flex flex-col gap-4">
            <Input
              label={t('onboarding.displayNameLabel')}
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder={t('onboarding.displayNamePlaceholder')}
            />
            <Input
              label={t('onboarding.ageLabel')}
              type="number"
              inputMode="numeric"
              min={1}
              value={age}
              onChange={(e) => setAge(e.target.value)}
              placeholder={t('common.optional')}
              error={!ageValid ? t('onboarding.ageError') : undefined}
            />
            <Input
              label={t('onboarding.cityLabel')}
              value={city}
              onChange={(e) => setCity(e.target.value)}
              placeholder={t('common.optional')}
            />
          </div>
          <div className="mt-auto pt-8">
            <Button
              fullWidth
              disabled={!nameValid || !ageValid}
              onClick={() => setStep(1)}
            >
              {t('onboarding.continue')}
            </Button>
          </div>
        </div>
      )}

      {step === 1 && (
        <div className="flex flex-1 flex-col">
          <button
            onClick={() => setStep(0)}
            className="text-text-muted hover:text-text mb-3 self-start rounded-sm text-sm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-focus)]"
          >
            ← {t('common.back')}
          </button>
          <h1 className="font-display text-text text-2xl font-semibold">
            {t('onboarding.interestsTitle')}
          </h1>
          <p className="text-text-muted mt-1 mb-6 text-sm">
            {t('onboarding.interestsSubtitle')}
          </p>

          <ConditionCombobox selected={interests} onSelect={addInterest} />

          {interests.length > 0 && (
            <ul className="mt-4 flex flex-wrap gap-2">
              {interests.map((d) => (
                <li key={d}>
                  <button
                    type="button"
                    onClick={() => removeInterest(d)}
                    aria-label={t('onboarding.removeInterest', { condition: d })}
                    className="border-primary bg-primary inline-flex h-10 items-center gap-1.5 rounded-full border pr-2.5 pl-3.5 text-sm font-medium whitespace-nowrap text-white transition-colors hover:opacity-90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-focus)]"
                  >
                    {d}
                    <CloseIcon className="h-3.5 w-3.5" aria-hidden />
                  </button>
                </li>
              ))}
            </ul>
          )}

          <div className="mt-auto flex flex-col gap-2 pt-8">
            <Button fullWidth onClick={() => finish(interests)}>
              {t('onboarding.getStarted')}
            </Button>
            <Button variant="ghost" fullWidth onClick={() => finish([])}>
              {t('onboarding.skipForNow')}
            </Button>
          </div>
        </div>
      )}
    </div>
  )
}
