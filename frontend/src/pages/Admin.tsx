import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Navigate } from 'react-router-dom'
import { Header } from '@/layout/Header'
import { Card, SectionTitle } from '@/components/Card'
import { Button } from '@/components/Button'
import { Input, Textarea, Select } from '@/components/Field'
import { BottomSheet } from '@/components/BottomSheet'
import { ConfirmDialog } from '@/components/ConfirmDialog'
import { SegmentedControl } from '@/components/SegmentedControl'
import { SkeletonList } from '@/components/Skeleton'
import { ErrorRetry } from '@/components/ErrorRetry'
import { EmptyState } from '@/components/EmptyState'
import { DiseasePill } from '@/components/Badge'
import { useAsync } from '@/hooks/useAsync'
import { api } from '@/mock/mockApi'
import { useApp } from '@/store/store'
import { timeAgo } from '@/lib/format'
import { DISEASES, DISEASE_COLORS, type Disease } from '@/lib/diseases'
import type { AppNotification, SupportGroup, Trial, TrialStatus } from '@/types'

const STATUSES: TrialStatus[] = [
  'recruiting',
  'not yet recruiting',
  'closed',
  'completed',
]

const inlineBtn =
  'rounded-sm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-focus)]'

type Tab = 'trials' | 'groups' | 'announcements' | 'sync'

/**
 * Admin Panel. Rendered only for the admin account (see the guard below and the
 * conditional nav tab). Every action here also hits a backend endpoint that
 * independently enforces role='admin' — this UI is convenience, not security.
 */
export function Admin() {
  const { t } = useTranslation()
  const { isAdmin, user } = useApp()
  const [tab, setTab] = useState<Tab>('trials')

  // Client-side guard. The server is the real gate (403), but non-admins
  // shouldn't see the panel at all. `user` may still be resolving its role, so
  // only redirect once we have an identity and it is definitely not admin.
  if (user && !isAdmin) return <Navigate to="/" replace />

  return (
    <div>
      <Header title={t('admin.title')} />
      <div className="px-4 pt-4">
        <SegmentedControl<Tab>
          ariaLabel={t('admin.sectionsAriaLabel')}
          value={tab}
          onChange={setTab}
          segments={[
            { value: 'trials', label: t('admin.tabs.trials') },
            { value: 'groups', label: t('admin.tabs.groups') },
            { value: 'announcements', label: t('admin.tabs.news') },
            { value: 'sync', label: t('admin.tabs.sync') },
          ]}
        />
      </div>
      <div className="px-4 py-4">
        {tab === 'trials' && <TrialsAdmin />}
        {tab === 'groups' && <GroupsAdmin />}
        {tab === 'announcements' && <AnnouncementsAdmin />}
        {tab === 'sync' && <SyncAdmin />}
      </div>
    </div>
  )
}

// --------------------------------------------------------------------------
// Trials
// --------------------------------------------------------------------------

function TrialsAdmin() {
  const { t: tr } = useTranslation()
  const { toast } = useApp()
  const { data, loading, error, reload } = useAsync(() => api.getTrials(), [])
  const [editing, setEditing] = useState<Trial | 'new' | null>(null)
  const [confirm, setConfirm] = useState<Trial | null>(null)

  async function remove(t: Trial) {
    try {
      await api.deleteTrial(t.id)
      toast(tr('admin.toast.trialDeleted'), 'success')
      reload()
    } catch {
      toast(tr('admin.toast.trialDeleteError'), 'error')
    }
  }

  return (
    <div>
      <div className="mb-3 flex items-center justify-between">
        <SectionTitle>{tr('admin.trials.title')}</SectionTitle>
        <Button size="sm" onClick={() => setEditing('new')}>
          {tr('admin.trials.new')}
        </Button>
      </div>

      {loading && <SkeletonList count={3} />}
      {!loading && error && (
        <ErrorRetry message={tr('admin.trials.loadError')} onRetry={reload} />
      )}
      {!loading && !error && data && data.length === 0 && (
        <EmptyState
          title={tr('admin.trials.emptyTitle')}
          body={tr('admin.trials.emptyBody')}
        />
      )}
      {!loading && !error && data && data.length > 0 && (
        <div className="flex flex-col gap-2">
          {data.map((t) => (
            <Card key={t.id} className="flex items-center gap-3">
              <DiseasePill disease={t.disease} />
              <span className="text-text min-w-0 flex-1 truncate text-sm font-medium">
                {t.title}
              </span>
              <button
                className={`text-primary text-sm ${inlineBtn}`}
                onClick={() => setEditing(t)}
              >
                {tr('common.edit')}
              </button>
              <button
                className={`text-danger text-sm ${inlineBtn}`}
                onClick={() => setConfirm(t)}
              >
                {tr('common.delete')}
              </button>
            </Card>
          ))}
        </div>
      )}

      {editing && (
        <TrialForm
          trial={editing === 'new' ? null : editing}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null)
            reload()
          }}
        />
      )}
      <ConfirmDialog
        open={confirm !== null}
        title={tr('admin.confirm.deleteTrialTitle')}
        body={tr('admin.confirm.deleteTrialBody')}
        confirmLabel={tr('common.delete')}
        destructive
        onCancel={() => setConfirm(null)}
        onConfirm={() => {
          if (confirm) void remove(confirm)
          setConfirm(null)
        }}
      />
    </div>
  )
}

function linesToArray(text: string): string[] {
  return text
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean)
}

function TrialForm({
  trial,
  onClose,
  onSaved,
}: {
  trial: Trial | null
  onClose: () => void
  onSaved: () => void
}) {
  const { t } = useTranslation()
  const { toast } = useApp()
  const [f, setF] = useState({
    title: trial?.title ?? '',
    disease: trial?.disease ?? DISEASES[0],
    phase: trial?.phase ?? 'Phase 2',
    city: trial?.city ?? '',
    country: trial?.country ?? '',
    status: trial?.status ?? ('recruiting' as TrialStatus),
    short_description: trial?.short_description ?? '',
    full_description: trial?.full_description ?? '',
    inclusion: (trial?.inclusion_criteria ?? []).join('\n'),
    exclusion: (trial?.exclusion_criteria ?? []).join('\n'),
    contact_name: trial?.contact_name ?? '',
    contact_email: trial?.contact_email ?? '',
    contact_phone: trial?.contact_phone ?? '',
  })
  const [saving, setSaving] = useState(false)
  const set = (k: keyof typeof f, v: string) => setF((p) => ({ ...p, [k]: v }))

  const valid =
    f.title.trim() &&
    f.city.trim() &&
    f.country.trim() &&
    f.short_description.trim() &&
    f.full_description.trim() &&
    f.contact_name.trim() &&
    f.contact_email.trim() &&
    f.contact_phone.trim()

  async function save() {
    if (!valid || saving) return
    setSaving(true)
    const body = {
      title: f.title.trim(),
      disease: f.disease as Disease,
      phase: f.phase.trim(),
      city: f.city.trim(),
      country: f.country.trim(),
      status: f.status,
      short_description: f.short_description.trim(),
      full_description: f.full_description.trim(),
      inclusion_criteria: linesToArray(f.inclusion),
      exclusion_criteria: linesToArray(f.exclusion),
      contact_name: f.contact_name.trim(),
      contact_email: f.contact_email.trim(),
      contact_phone: f.contact_phone.trim(),
    }
    try {
      if (trial) {
        await api.updateTrial(trial.id, body)
        toast(t('admin.toast.trialUpdated'), 'success')
      } else {
        // centers are managed elsewhere; new trials start with none.
        await api.createTrial({ ...body, centers: [] })
        toast(t('admin.toast.trialCreated'), 'success')
      }
      onSaved()
    } catch {
      toast(t('admin.toast.trialSaveError'), 'error')
      setSaving(false)
    }
  }

  return (
    <BottomSheet
      open
      onClose={onClose}
      title={trial ? t('admin.trials.editTitle') : t('admin.trials.new')}
    >
      <div className="space-y-3">
        <Input
          label={t('admin.fields.title')}
          required
          value={f.title}
          onChange={(e) => set('title', e.target.value)}
        />
        <div className="grid grid-cols-2 gap-3">
          <Select
            label={t('admin.fields.disease')}
            value={f.disease}
            onChange={(e) => set('disease', e.target.value)}
          >
            {DISEASES.map((d) => (
              <option key={d} value={d}>
                {d}
              </option>
            ))}
          </Select>
          <Select
            label={t('admin.fields.status')}
            value={f.status}
            onChange={(e) => set('status', e.target.value)}
          >
            {STATUSES.map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </Select>
        </div>
        <div className="grid grid-cols-3 gap-3">
          <Input
            label={t('admin.fields.phase')}
            value={f.phase}
            onChange={(e) => set('phase', e.target.value)}
          />
          <Input
            label={t('admin.fields.city')}
            required
            value={f.city}
            onChange={(e) => set('city', e.target.value)}
          />
          <Input
            label={t('admin.fields.country')}
            required
            value={f.country}
            onChange={(e) => set('country', e.target.value)}
          />
        </div>
        <Textarea
          label={t('admin.fields.shortDescription')}
          required
          value={f.short_description}
          onChange={(e) => set('short_description', e.target.value)}
        />
        <Textarea
          label={t('admin.fields.fullDescription')}
          required
          value={f.full_description}
          onChange={(e) => set('full_description', e.target.value)}
        />
        <Textarea
          label={t('admin.fields.inclusionCriteria')}
          value={f.inclusion}
          onChange={(e) => set('inclusion', e.target.value)}
        />
        <Textarea
          label={t('admin.fields.exclusionCriteria')}
          value={f.exclusion}
          onChange={(e) => set('exclusion', e.target.value)}
        />
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <Input
            label={t('admin.fields.contactName')}
            required
            value={f.contact_name}
            onChange={(e) => set('contact_name', e.target.value)}
          />
          <Input
            label={t('admin.fields.contactEmail')}
            required
            value={f.contact_email}
            onChange={(e) => set('contact_email', e.target.value)}
          />
          <Input
            label={t('admin.fields.contactPhone')}
            required
            value={f.contact_phone}
            onChange={(e) => set('contact_phone', e.target.value)}
          />
        </div>
        <div className="flex justify-end gap-2 pt-1">
          <Button variant="ghost" onClick={onClose}>
            {t('common.cancel')}
          </Button>
          <Button disabled={!valid} loading={saving} onClick={save}>
            {trial ? t('admin.buttons.saveChanges') : t('admin.trials.create')}
          </Button>
        </div>
      </div>
    </BottomSheet>
  )
}

// --------------------------------------------------------------------------
// Support groups
// --------------------------------------------------------------------------

function GroupsAdmin() {
  const { t } = useTranslation()
  const { toast } = useApp()
  const { data, loading, error, reload } = useAsync(() => api.getGroups(), [])
  const [editing, setEditing] = useState<SupportGroup | 'new' | null>(null)
  const [confirm, setConfirm] = useState<SupportGroup | null>(null)

  async function remove(g: SupportGroup) {
    try {
      await api.deleteGroup(g.id)
      toast(t('admin.toast.groupDeleted'), 'success')
      reload()
    } catch {
      toast(t('admin.toast.groupDeleteError'), 'error')
    }
  }

  return (
    <div>
      <div className="mb-3 flex items-center justify-between">
        <SectionTitle>{t('admin.groups.title')}</SectionTitle>
        <Button size="sm" onClick={() => setEditing('new')}>
          {t('admin.groups.new')}
        </Button>
      </div>

      {loading && <SkeletonList count={3} />}
      {!loading && error && (
        <ErrorRetry message={t('admin.groups.loadError')} onRetry={reload} />
      )}
      {!loading && !error && data && (
        <div className="flex flex-col gap-2">
          {data.map((g) => (
            <Card key={g.id} className="flex items-center gap-3">
              <span
                className="h-3 w-3 shrink-0 rounded-full"
                style={{ backgroundColor: g.color }}
                aria-hidden
              />
              <span className="text-text min-w-0 flex-1 truncate text-sm font-medium">
                {g.name}
              </span>
              <button
                className={`text-primary text-sm ${inlineBtn}`}
                onClick={() => setEditing(g)}
              >
                {t('common.edit')}
              </button>
              <button
                className={`text-danger text-sm ${inlineBtn}`}
                onClick={() => setConfirm(g)}
              >
                {t('common.delete')}
              </button>
            </Card>
          ))}
        </div>
      )}

      {editing && (
        <GroupForm
          group={editing === 'new' ? null : editing}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null)
            reload()
          }}
        />
      )}
      <ConfirmDialog
        open={confirm !== null}
        title={t('admin.confirm.deleteGroupTitle')}
        body={t('admin.confirm.deleteGroupBody')}
        confirmLabel={t('common.delete')}
        destructive
        onCancel={() => setConfirm(null)}
        onConfirm={() => {
          if (confirm) void remove(confirm)
          setConfirm(null)
        }}
      />
    </div>
  )
}

function GroupForm({
  group,
  onClose,
  onSaved,
}: {
  group: SupportGroup | null
  onClose: () => void
  onSaved: () => void
}) {
  const { t } = useTranslation()
  const { toast } = useApp()
  const [name, setName] = useState(group?.name ?? '')
  const [disease, setDisease] = useState<Disease>(group?.disease ?? DISEASES[0])
  const [description, setDescription] = useState(group?.description ?? '')
  const [color, setColor] = useState(
    group?.color ?? DISEASE_COLORS[DISEASES[0]]
  )
  const [saving, setSaving] = useState(false)
  const valid = name.trim() && description.trim() && color.trim()

  async function save() {
    if (!valid || saving) return
    setSaving(true)
    const body = {
      name: name.trim(),
      disease,
      description: description.trim(),
      color: color.trim(),
    }
    try {
      if (group) {
        await api.updateGroup(group.id, body)
        toast(t('admin.toast.groupUpdated'), 'success')
      } else {
        await api.createGroup(body)
        toast(t('admin.toast.groupCreated'), 'success')
      }
      onSaved()
    } catch {
      toast(t('admin.toast.groupSaveError'), 'error')
      setSaving(false)
    }
  }

  return (
    <BottomSheet
      open
      onClose={onClose}
      title={group ? t('admin.groups.editTitle') : t('admin.groups.new')}
    >
      <div className="space-y-3">
        <Input
          label={t('admin.fields.name')}
          required
          value={name}
          onChange={(e) => setName(e.target.value)}
        />
        <Select
          label={t('admin.fields.disease')}
          value={disease}
          onChange={(e) => {
            const d = e.target.value as Disease
            setDisease(d)
            if (!group) setColor(DISEASE_COLORS[d])
          }}
        >
          {DISEASES.map((d) => (
            <option key={d} value={d}>
              {d}
            </option>
          ))}
        </Select>
        <Textarea
          label={t('admin.fields.description')}
          required
          value={description}
          onChange={(e) => setDescription(e.target.value)}
        />
        <Input
          label={t('admin.fields.accentColour')}
          value={color}
          onChange={(e) => setColor(e.target.value)}
        />
        <div className="flex justify-end gap-2 pt-1">
          <Button variant="ghost" onClick={onClose}>
            {t('common.cancel')}
          </Button>
          <Button disabled={!valid} loading={saving} onClick={save}>
            {group ? t('admin.buttons.saveChanges') : t('admin.groups.create')}
          </Button>
        </div>
      </div>
    </BottomSheet>
  )
}

// --------------------------------------------------------------------------
// Announcements (notifications)
// --------------------------------------------------------------------------

function AnnouncementsAdmin() {
  const { t } = useTranslation()
  const { toast } = useApp()
  const { data, loading, error, reload } = useAsync(
    () => api.getNotifications(),
    []
  )
  const [title, setTitle] = useState('')
  const [body, setBody] = useState('')
  const [trialId, setTrialId] = useState('')
  const [saving, setSaving] = useState(false)
  const [confirm, setConfirm] = useState<AppNotification | null>(null)

  async function create() {
    if (!title.trim() || !body.trim() || saving) return
    setSaving(true)
    try {
      await api.createNotification({
        title: title.trim(),
        body: body.trim(),
        trial_id: trialId.trim() || undefined,
      })
      setTitle('')
      setBody('')
      setTrialId('')
      toast(t('admin.toast.announcementPosted'), 'success')
      reload()
    } catch {
      toast(t('admin.toast.announcementPostError'), 'error')
    } finally {
      setSaving(false)
    }
  }

  async function remove(n: AppNotification) {
    try {
      await api.deleteNotification(n.id)
      toast(t('admin.toast.announcementDeleted'), 'success')
      reload()
    } catch {
      toast(t('admin.toast.announcementDeleteError'), 'error')
    }
  }

  return (
    <div className="space-y-5">
      <Card className="space-y-3">
        <SectionTitle>{t('admin.announcements.newTitle')}</SectionTitle>
        <Input
          label={t('admin.fields.title')}
          required
          value={title}
          onChange={(e) => setTitle(e.target.value)}
        />
        <Textarea
          label={t('admin.fields.message')}
          required
          value={body}
          onChange={(e) => setBody(e.target.value)}
        />
        <Input
          label={t('admin.fields.linkedTrialId')}
          placeholder={t('admin.announcements.trialIdPlaceholder')}
          value={trialId}
          onChange={(e) => setTrialId(e.target.value)}
        />
        <div className="flex justify-end">
          <Button
            disabled={!title.trim() || !body.trim()}
            loading={saving}
            onClick={create}
          >
            {t('admin.announcements.post')}
          </Button>
        </div>
      </Card>

      <section>
        <SectionTitle>{t('admin.announcements.existing')}</SectionTitle>
        {loading && <SkeletonList count={2} />}
        {!loading && error && (
          <ErrorRetry
            message={t('admin.announcements.loadError')}
            onRetry={reload}
          />
        )}
        {!loading && !error && data && data.length === 0 && (
          <p className="text-text-muted text-sm">
            {t('admin.announcements.empty')}
          </p>
        )}
        {!loading && !error && data && data.length > 0 && (
          <div className="flex flex-col gap-2">
            {data.map((n) => (
              <Card key={n.id} className="flex items-start gap-3">
                <div className="min-w-0 flex-1">
                  <p className="text-text text-sm font-medium">{n.title}</p>
                  <p className="text-text-muted text-sm">{n.body}</p>
                </div>
                <button
                  className={`text-danger shrink-0 text-sm ${inlineBtn}`}
                  onClick={() => setConfirm(n)}
                >
                  {t('common.delete')}
                </button>
              </Card>
            ))}
          </div>
        )}
      </section>

      <ConfirmDialog
        open={confirm !== null}
        title={t('admin.confirm.deleteAnnouncementTitle')}
        confirmLabel={t('common.delete')}
        destructive
        onCancel={() => setConfirm(null)}
        onConfirm={() => {
          if (confirm) void remove(confirm)
          setConfirm(null)
        }}
      />
    </div>
  )
}

// --------------------------------------------------------------------------
// Synchronisation status (read-only observability)
// --------------------------------------------------------------------------

function SyncAdmin() {
  const { t } = useTranslation()
  const { toast } = useApp()
  const { data, loading, error, reload } = useAsync(
    () => api.getSyncStatus(),
    []
  )
  const [busy, setBusy] = useState(false)
  const [diseases, setDiseases] = useState('')
  const [countries, setCountries] = useState('')

  const running = data?.state.running
  const paused = data?.state.paused

  async function run(mode: 'full' | 'incremental', scoped: boolean) {
    if (busy) return
    setBusy(true)
    try {
      await api.runSync({
        mode,
        diseases: scoped ? splitList(diseases) : undefined,
        countries: scoped ? splitList(countries) : undefined,
      })
      toast('Synchronisation started — refresh for progress.', 'success')
      setTimeout(reload, 1500)
    } catch {
      toast('Couldn’t start synchronisation (already running?).', 'error')
    } finally {
      setBusy(false)
    }
  }

  async function toggle(pause: boolean) {
    try {
      await (pause ? api.pauseSync() : api.resumeSync())
      reload()
    } catch {
      toast('Couldn’t update the schedule.', 'error')
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <SectionTitle>CTIS synchronisation</SectionTitle>
        <Button size="sm" variant="secondary" onClick={reload}>
          Refresh
        </Button>
      </div>

      {loading && <SkeletonList count={1} />}
      {!loading && error && (
        <ErrorRetry message="Couldn’t load sync status." onRetry={reload} />
      )}

      {!loading && !error && data && (
        <>
          {/* Catalogue + schedule overview */}
          <Card className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <Metric label="Trials" value={data.catalogue.totalTrials} />
            <Metric label="Diseases" value={data.catalogue.diseases} />
            <Metric label="Countries" value={data.catalogue.countries} />
            <Metric
              label="Supported"
              value={data.catalogue.supportedDiseaseAreas}
            />
          </Card>

          {/* Controls */}
          <Card className="space-y-3">
            <div className="flex flex-wrap items-center gap-2">
              <Button
                size="sm"
                loading={busy}
                disabled={running}
                onClick={() => run('full', false)}
              >
                Import all Europe
              </Button>
              <Button
                size="sm"
                variant="secondary"
                disabled={busy || running}
                onClick={() => run('incremental', false)}
              >
                Incremental sync
              </Button>
              <Button
                size="sm"
                variant={paused ? 'primary' : 'secondary'}
                onClick={() => toggle(!paused)}
              >
                {paused ? 'Resume schedule' : 'Pause schedule'}
              </Button>
              {running && (
                <span className="text-text-muted font-mono text-xs">
                  running…
                </span>
              )}
            </div>
            <div className="grid gap-2 sm:grid-cols-2">
              <Input
                label="Diseases (comma-separated, optional)"
                placeholder="e.g. Lung Cancer, Asthma"
                value={diseases}
                onChange={(e) => setDiseases(e.target.value)}
              />
              <Input
                label="Countries (comma-separated, optional)"
                placeholder="e.g. Germany, France"
                value={countries}
                onChange={(e) => setCountries(e.target.value)}
              />
            </div>
            <Button
              size="sm"
              variant="secondary"
              disabled={busy || running}
              onClick={() => run('full', true)}
            >
              Force full sync (selected)
            </Button>
            <p className="text-text-muted text-xs">
              Next scheduled sync:{' '}
              {data.state.next_run_at
                ? timeAgo(data.state.next_run_at)
                : 'not scheduled'}{' '}
              · every {data.state.interval_hours}h{paused ? ' · paused' : ''}
            </p>
          </Card>

          {/* Last run */}
          {data.last && (
            <Card className="space-y-3">
              <div className="flex items-center justify-between">
                <SyncStatusPill status={data.last.status} />
                <span className="text-text-muted font-mono text-xs">
                  {data.last.mode} · {timeAgo(data.last.finished_at)}
                </span>
              </div>
              <div className="grid grid-cols-3 gap-3">
                <Metric label="Imported" value={data.last.trials_imported} />
                <Metric label="Updated" value={data.last.trials_updated} />
                <Metric label="Skipped" value={data.last.trials_skipped} />
                <Metric label="Failed" value={data.last.trials_failed} />
                <Metric label="Seen" value={data.last.trials_seen} />
                <Metric
                  label="Duration"
                  value={`${(data.last.duration_ms / 1000).toFixed(1)}s`}
                />
              </div>
              {data.last.message && (
                <p className="text-text-muted text-xs">{data.last.message}</p>
              )}
            </Card>
          )}
          {data.lastError && (
            <Card className="border-danger/50">
              <p className="text-danger text-sm font-medium">Last error</p>
              <p className="text-text-muted mt-1 text-xs">
                {timeAgo(data.lastError.finished_at)} — {data.lastError.message}
              </p>
            </Card>
          )}
        </>
      )}
    </div>
  )
}

function splitList(raw: string): string[] | undefined {
  const list = raw
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean)
  return list.length ? list : undefined
}

function Metric({ label, value }: { label: string; value: number | string }) {
  return (
    <div>
      <p className="font-display text-text text-lg font-semibold">{value}</p>
      <p className="text-text-muted font-mono text-xs uppercase">{label}</p>
    </div>
  )
}

function SyncStatusPill({ status }: { status: string }) {
  const tone =
    status === 'success'
      ? 'bg-success/12 text-success'
      : status === 'error'
        ? 'bg-danger/12 text-danger'
        : 'bg-warning/12 text-warning'
  return (
    <span
      className={`inline-flex items-center rounded-full px-2.5 py-1 font-mono text-xs font-medium ${tone}`}
    >
      {status}
    </span>
  )
}
