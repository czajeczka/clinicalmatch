import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import type { GroupInvitation } from '@/types'

const getInvitations = vi.fn()
const acceptInvitation = vi.fn()
const declineInvitation = vi.fn()

vi.mock('@/mock/mockApi', () => ({
  api: {
    getInvitations: (...a: unknown[]) => getInvitations(...a),
    acceptInvitation: (...a: unknown[]) => acceptInvitation(...a),
    declineInvitation: (...a: unknown[]) => declineInvitation(...a),
  },
}))

import { InvitationsInbox } from './InvitationsInbox'
import { AppProvider } from '@/store/store'

const INVITE: GroupInvitation = {
  id: 'inv-1',
  group_id: 'g-t2d',
  inviter_id: 'u-dana',
  invitee_id: 'u-me',
  status: 'pending',
  created_at: '2026-01-01T09:00:00.000Z',
  group_name: 'Type 2 Diabetes',
  group_disease: 'Type 2 Diabetes',
  inviter_name: 'Dana',
}

function renderInbox() {
  return render(
    <MemoryRouter>
      <AppProvider>
        <InvitationsInbox />
      </AppProvider>
    </MemoryRouter>
  )
}

describe('InvitationsInbox', () => {
  beforeEach(() => {
    localStorage.clear()
    getInvitations.mockReset()
    acceptInvitation.mockReset()
    declineInvitation.mockReset()
  })

  it('renders pending invitations with inviter + group', async () => {
    getInvitations.mockResolvedValue([INVITE])
    renderInbox()

    expect(await screen.findByText(/dana/i)).toBeInTheDocument()
    expect(screen.getByText(/invited you to/i)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /accept/i })).toBeInTheDocument()
  })

  it('renders nothing when there are no invitations', async () => {
    getInvitations.mockResolvedValue([])
    renderInbox()

    await waitFor(() => expect(getInvitations).toHaveBeenCalled())
    expect(screen.queryByText(/^invitations/i)).not.toBeInTheDocument()
  })

  it('accepts an invitation (joins) and refetches', async () => {
    getInvitations.mockResolvedValueOnce([INVITE]).mockResolvedValue([])
    acceptInvitation.mockResolvedValue({
      status: 'accepted',
      group_id: 'g-t2d',
    })
    renderInbox()

    fireEvent.click(await screen.findByRole('button', { name: /accept/i }))
    await waitFor(() => expect(acceptInvitation).toHaveBeenCalledWith('inv-1'))
  })

  it('declines an invitation', async () => {
    getInvitations.mockResolvedValueOnce([INVITE]).mockResolvedValue([])
    declineInvitation.mockResolvedValue(undefined)
    renderInbox()

    fireEvent.click(await screen.findByRole('button', { name: /decline/i }))
    await waitFor(() => expect(declineInvitation).toHaveBeenCalledWith('inv-1'))
  })
})
