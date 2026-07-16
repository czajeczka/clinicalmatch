import { useState, type FormEvent } from 'react'
import { Card } from './Card'
import { Button } from './Button'
import { Avatar } from './Avatar'
import { EmptyState } from './EmptyState'
import { ErrorRetry } from './ErrorRetry'
import { SkeletonList } from './Skeleton'
import { UsersIcon } from './icons'
import { cn } from '@/lib/cn'
import { useAsync } from '@/hooks/useAsync'
import { api } from '@/mock/mockApi'
import { useApp } from '@/store/store'
import type { GroupMessage } from '@/types'

// Community chat panel for a support group. Member-gated (the backend returns
// 403 for non-members), flat + chronological. Non-members see a join prompt and
// no fetch is issued. Distinct from the thread-based discussions feed.

function initialsOf(name: string): string {
  const parts = name.trim().split(/\s+/).slice(0, 2)
  const initials = parts.map((w) => w[0]?.toUpperCase() ?? '').join('')
  return initials || '?'
}

function shortTime(iso: string): string {
  const d = new Date(iso)
  return Number.isNaN(d.getTime())
    ? ''
    : d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
}

function ChatHeader() {
  return (
    <h2 className="text-text flex items-center gap-2 text-sm font-semibold">
      <span className="text-primary">
        <UsersIcon className="h-4 w-4" />
      </span>
      Community chat
    </h2>
  )
}

export function GroupChat({
  groupId,
  groupName,
}: {
  groupId: string
  groupName: string
}) {
  const { isJoined, toggleJoin, user, toast } = useApp()
  const joined = isJoined(groupId)
  const [draft, setDraft] = useState('')
  const [sending, setSending] = useState(false)

  // Only fetch when the device is a member; otherwise resolve empty so the
  // backend's 403 is never triggered and the join prompt is shown instead.
  const { data, loading, error, reload } = useAsync<GroupMessage[]>(
    () => (joined ? api.getGroupMessages(groupId) : Promise.resolve([])),
    [groupId, joined]
  )

  if (!joined) {
    return (
      <Card className="space-y-3">
        <ChatHeader />
        <p className="text-text-muted text-sm">
          The community chat is a members-only space — a calm place to talk in
          real time. Join to read and post.
        </p>
        <Button
          size="sm"
          fullWidth
          onClick={() => toggleJoin(groupId, groupName)}
        >
          Join {groupName} to chat
        </Button>
      </Card>
    )
  }

  const messages = data ?? []

  const send = (e: FormEvent) => {
    e.preventDefault()
    const content = draft.trim()
    if (!content || sending) return
    setSending(true)
    api
      .postGroupMessage(groupId, content)
      .then(() => {
        setDraft('')
        reload()
      })
      .catch(() => toast('Couldn’t send your message', 'error'))
      .finally(() => setSending(false))
  }

  return (
    <Card className="space-y-3">
      <ChatHeader />

      <div
        role="log"
        aria-label="Community chat messages"
        className="max-h-80 space-y-3 overflow-y-auto pr-1"
      >
        {loading && <SkeletonList count={3} />}
        {!loading && error && (
          <ErrorRetry message="Couldn’t load the chat." onRetry={reload} />
        )}
        {!loading && !error && messages.length === 0 && (
          <EmptyState
            icon={<UsersIcon className="h-8 w-8" />}
            title="No messages yet"
            body="Say hello 👋 — be the first to post."
          />
        )}
        {!loading &&
          !error &&
          messages.map((m) => {
            const own = !!user && m.author_id === user.id
            return (
              <div
                key={m.id}
                className={cn('flex gap-2', own && 'flex-row-reverse')}
              >
                <Avatar initials={initialsOf(m.author_name)} size="sm" />
                <div
                  className={cn(
                    'min-w-0 rounded-[var(--radius-card)] px-3 py-2 text-sm',
                    own ? 'bg-primary/10' : 'border-border bg-surface border'
                  )}
                >
                  <div className="mb-0.5 flex items-baseline gap-2">
                    <span className="text-text truncate text-xs font-semibold">
                      {own ? 'You' : m.author_name}
                    </span>
                    <span className="text-text-muted font-mono text-[10px]">
                      {shortTime(m.created_at)}
                    </span>
                  </div>
                  <p className="text-text break-words whitespace-pre-wrap">
                    {m.content}
                  </p>
                </div>
              </div>
            )
          })}
      </div>

      <form onSubmit={send} className="flex items-center gap-2">
        <input
          type="text"
          aria-label="Message"
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          placeholder={`Message ${groupName}…`}
          maxLength={4000}
          className="border-border bg-surface text-text placeholder:text-text-muted focus:border-primary/50 focus:ring-primary/15 h-10 w-full rounded-full border px-4 text-sm outline-none focus:ring-2"
        />
        <Button
          type="submit"
          size="sm"
          loading={sending}
          disabled={!draft.trim()}
        >
          Send
        </Button>
      </form>
    </Card>
  )
}
