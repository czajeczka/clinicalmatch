import { useState } from 'react'
import { Card } from './Card'
import { Button } from './Button'
import { MailIcon, UsersIcon } from './icons'
import { useAsync } from '@/hooks/useAsync'
import { api } from '@/mock/mockApi'
import { useApp } from '@/store/store'
import type { GroupInvitation } from '@/types'

// The invitee's pending community invitations (GET /invitations). Accepting
// joins the group (the backend creates the membership; we mirror it into the
// store via markJoined so chat/board gates unlock immediately). Rendered as a
// secondary surface at the top of the Communities page — hidden when there are
// none, or on load/error, so it never clutters the screen.

export function InvitationsInbox() {
  const { markJoined, toast } = useApp()
  const { data, error, reload } = useAsync<GroupInvitation[]>(
    () => api.getInvitations(),
    []
  )
  const [busyId, setBusyId] = useState<string | null>(null)

  const invites = data ?? []
  if (error || invites.length === 0) return null

  const accept = (inv: GroupInvitation) => {
    setBusyId(inv.id)
    api
      .acceptInvitation(inv.id)
      .then((r) => {
        markJoined(r.group_id)
        toast(`Joined ${inv.group_name ?? 'the community'}`, 'success')
        reload()
      })
      .catch(() => toast('Couldn’t accept the invitation', 'error'))
      .finally(() => setBusyId(null))
  }

  const decline = (inv: GroupInvitation) => {
    setBusyId(inv.id)
    api
      .declineInvitation(inv.id)
      .then(() => {
        toast('Invitation declined')
        reload()
      })
      .catch(() => toast('Couldn’t decline the invitation', 'error'))
      .finally(() => setBusyId(null))
  }

  return (
    <section aria-label="Your invitations" className="space-y-3">
      <h2 className="text-text flex items-center gap-2 text-sm font-semibold">
        <span className="text-primary">
          <MailIcon className="h-4 w-4" />
        </span>
        Invitations ({invites.length})
      </h2>
      <ul className="space-y-2">
        {invites.map((inv) => (
          <li key={inv.id}>
            <Card className="flex flex-col gap-3 sm:flex-row sm:items-center">
              <div className="flex min-w-0 flex-1 items-start gap-2">
                <span className="text-text-muted mt-0.5">
                  <UsersIcon className="h-4 w-4" />
                </span>
                <p className="text-text text-sm">
                  <span className="font-medium">
                    {inv.inviter_name ?? 'A member'}
                  </span>{' '}
                  invited you to{' '}
                  <span className="font-medium">
                    {inv.group_name ?? 'a community'}
                  </span>
                  {inv.group_disease ? ` · ${inv.group_disease}` : ''}
                </p>
              </div>
              <div className="flex shrink-0 gap-2">
                <Button
                  size="sm"
                  loading={busyId === inv.id}
                  onClick={() => accept(inv)}
                >
                  Accept
                </Button>
                <Button
                  size="sm"
                  variant="secondary"
                  disabled={busyId === inv.id}
                  onClick={() => decline(inv)}
                >
                  Decline
                </Button>
              </div>
            </Card>
          </li>
        ))}
      </ul>
    </section>
  )
}
