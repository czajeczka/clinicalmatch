import { useState, type FormEvent } from 'react'
import { BottomSheet } from './BottomSheet'
import { Button } from './Button'
import { Avatar } from './Avatar'
import { CheckIcon } from './icons'
import { api } from '@/mock/mockApi'
import { useApp } from '@/store/store'
import type { User } from '@/types'

// Invite an existing ClinicalMatch member to a group. Search by display name
// (GET /users?search=), then POST /groups/:id/invitations per pick. Idempotent
// on the backend; we surface "already a member" and disable a person once
// invited. Members-only — the opener (Board) only shows it to members.

function initialsOf(name: string): string {
  const parts = name.trim().split(/\s+/).slice(0, 2)
  return parts.map((w) => w[0]?.toUpperCase() ?? '').join('') || '?'
}

export function InviteDialog({
  open,
  onClose,
  groupId,
  groupName,
}: {
  open: boolean
  onClose: () => void
  groupId: string
  groupName: string
}) {
  const { toast, user } = useApp()
  const [query, setQuery] = useState('')
  const [results, setResults] = useState<User[]>([])
  const [searched, setSearched] = useState(false)
  const [searching, setSearching] = useState(false)
  const [invitedIds, setInvitedIds] = useState<string[]>([])

  const search = (e: FormEvent) => {
    e.preventDefault()
    const term = query.trim()
    if (!term) return
    setSearching(true)
    api
      .searchUsers(term)
      .then((users) => {
        // Don't offer to invite yourself (the backend 400s on it anyway).
        setResults(users.filter((u) => u.id !== user?.id))
        setSearched(true)
      })
      .catch(() => toast('Couldn’t search members', 'error'))
      .finally(() => setSearching(false))
  }

  const invite = (u: User) => {
    api
      .inviteToGroup(groupId, u.id)
      .then((r) => {
        if (r && 'status' in r && r.status === 'already_member') {
          toast(`${u.display_name} is already a member`)
        } else {
          toast(`Invited ${u.display_name}`, 'success')
        }
        setInvitedIds((prev) => [...prev, u.id])
      })
      .catch(() => toast('Couldn’t send the invitation', 'error'))
  }

  return (
    <BottomSheet open={open} onClose={onClose} title={`Invite to ${groupName}`}>
      <div className="space-y-4 px-4 pb-5">
        <form onSubmit={search} className="flex items-center gap-2">
          <input
            type="search"
            aria-label="Search people by name"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search members by name…"
            className="border-border bg-surface text-text placeholder:text-text-muted focus:border-primary/50 focus:ring-primary/15 h-10 w-full rounded-full border px-4 text-sm outline-none focus:ring-2"
          />
          <Button
            type="submit"
            size="sm"
            loading={searching}
            disabled={!query.trim()}
          >
            Search
          </Button>
        </form>

        {results.length === 0 ? (
          <p className="text-text-muted py-2 text-sm">
            {searched
              ? 'No members found. Try a different name.'
              : 'Search for a ClinicalMatch member by name to invite them.'}
          </p>
        ) : (
          <ul className="space-y-2">
            {results.map((u) => {
              const invited = invitedIds.includes(u.id)
              return (
                <li
                  key={u.id}
                  className="flex items-center gap-3 rounded-[var(--radius-card)] px-1 py-1.5"
                >
                  <Avatar initials={initialsOf(u.display_name)} size="sm" />
                  <span className="text-text min-w-0 flex-1 truncate text-sm font-medium">
                    {u.display_name}
                  </span>
                  <Button
                    size="sm"
                    variant={invited ? 'secondary' : 'primary'}
                    disabled={invited}
                    onClick={() => invite(u)}
                  >
                    {invited ? (
                      <>
                        <CheckIcon className="h-4 w-4" /> Invited
                      </>
                    ) : (
                      'Invite'
                    )}
                  </Button>
                </li>
              )
            })}
          </ul>
        )}
      </div>
    </BottomSheet>
  )
}
