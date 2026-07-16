import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import type { GroupMember } from '@/types'

const getGroupMembers = vi.fn()

vi.mock('@/mock/mockApi', () => ({
  api: {
    getGroupMembers: (...args: unknown[]) => getGroupMembers(...args),
  },
}))

import { GroupMembers } from './GroupMembers'

const GROUP_ID = 'g-t2d'

function member(
  name: string,
  role: GroupMember['role'],
  iso = '2026-01-01T09:00:00.000Z'
): GroupMember {
  return { user_id: `u-${name}`, display_name: name, role, joined_at: iso }
}

describe('GroupMembers', () => {
  beforeEach(() => getGroupMembers.mockReset())

  it('lists members with a moderator badge and a member count', async () => {
    getGroupMembers.mockResolvedValue([
      member('Dana', 'moderator'),
      member('Ada', 'member'),
      member('Bo', 'member'),
    ])
    render(<GroupMembers groupId={GROUP_ID} />)

    expect(await screen.findByText('Dana')).toBeInTheDocument()
    expect(screen.getByText('Ada')).toBeInTheDocument()
    // Role badge for the moderator.
    expect(screen.getByText(/moderator/i)).toBeInTheDocument()
    // A member count is shown.
    expect(screen.getByText(/3 members/i)).toBeInTheDocument()
    expect(getGroupMembers).toHaveBeenCalledWith(GROUP_ID)
  })

  it('shows an empty state when the group has no members', async () => {
    getGroupMembers.mockResolvedValue([])
    render(<GroupMembers groupId={GROUP_ID} />)

    expect(await screen.findByText(/no members yet/i)).toBeInTheDocument()
  })

  it('shows an error state with a working retry', async () => {
    getGroupMembers.mockRejectedValueOnce(new Error('boom'))
    getGroupMembers.mockResolvedValue([member('Ada', 'member')])
    render(<GroupMembers groupId={GROUP_ID} />)

    const retry = await screen.findByRole('button', {
      name: /try again|retry/i,
    })
    fireEvent.click(retry)
    await waitFor(() => expect(screen.getByText('Ada')).toBeInTheDocument())
  })
})
