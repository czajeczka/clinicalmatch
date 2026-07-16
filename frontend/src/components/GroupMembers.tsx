import { Card } from './Card'
import { Avatar } from './Avatar'
import { EmptyState } from './EmptyState'
import { ErrorRetry } from './ErrorRetry'
import { SkeletonList } from './Skeleton'
import { UsersIcon } from './icons'
import { cn } from '@/lib/cn'
import { useAsync } from '@/hooks/useAsync'
import { api } from '@/mock/mockApi'
import type { GroupMember, MembershipRole } from '@/types'

// The group's real membership from the backend (GET /groups/:id/members):
// moderators/admins first, then join order. Distinct from the local-mock
// "member directory" that powers the buddy-finder discovery feature.

function initialsOf(name: string): string {
  const parts = name.trim().split(/\s+/).slice(0, 2)
  return parts.map((w) => w[0]?.toUpperCase() ?? '').join('') || '?'
}

function joinedLabel(iso: string): string {
  const d = new Date(iso)
  return Number.isNaN(d.getTime())
    ? ''
    : d.toLocaleDateString(undefined, { year: 'numeric', month: 'short' })
}

const ROLE_LABEL: Record<MembershipRole, string> = {
  member: 'Member',
  moderator: 'Moderator',
  admin: 'Admin',
}

/** Role pill — shown only for elevated roles (moderator/admin). Colour is
 *  paired with text, never colour-only, for accessibility. */
function RoleBadge({ role }: { role: MembershipRole }) {
  if (role === 'member') return null
  const styles =
    role === 'moderator'
      ? 'bg-primary/12 text-primary'
      : 'bg-secondary/12 text-secondary'
  return (
    <span
      className={cn(
        'inline-flex items-center rounded-full px-2 py-0.5 font-mono text-[10px] font-medium',
        styles
      )}
    >
      {ROLE_LABEL[role]}
    </span>
  )
}

export function GroupMembers({ groupId }: { groupId: string }) {
  const { data, loading, error, reload } = useAsync<GroupMember[]>(
    () => api.getGroupMembers(groupId),
    [groupId]
  )

  if (loading) return <SkeletonList count={6} />
  if (error)
    return <ErrorRetry message="Couldn’t load the members." onRetry={reload} />

  const members = data ?? []
  if (members.length === 0) {
    return (
      <EmptyState
        icon={<UsersIcon className="h-8 w-8" />}
        title="No members yet"
        body="Be the first to join this community."
      />
    )
  }

  return (
    <div className="space-y-3">
      <h2 className="text-text-muted px-1 font-mono text-xs uppercase">
        {members.length} {members.length === 1 ? 'member' : 'members'}
      </h2>
      <ul className="space-y-2">
        {members.map((m) => (
          <li key={m.user_id}>
            <Card className="flex items-center gap-3">
              <Avatar initials={initialsOf(m.display_name)} size="sm" />
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2">
                  <span className="text-text truncate text-sm font-medium">
                    {m.display_name}
                  </span>
                  <RoleBadge role={m.role} />
                </div>
                {m.joined_at && (
                  <span className="text-text-muted font-mono text-xs">
                    Joined {joinedLabel(m.joined_at)}
                  </span>
                )}
              </div>
            </Card>
          </li>
        ))}
      </ul>
    </div>
  )
}
