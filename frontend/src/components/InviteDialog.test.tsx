import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import type { User } from '@/types'

const searchUsers = vi.fn()
const inviteToGroup = vi.fn()

vi.mock('@/mock/mockApi', () => ({
  api: {
    searchUsers: (...a: unknown[]) => searchUsers(...a),
    inviteToGroup: (...a: unknown[]) => inviteToGroup(...a),
  },
}))

import { InviteDialog } from './InviteDialog'
import { AppProvider } from '@/store/store'

function user(id: string, name: string): User {
  return { id, display_name: name, interests: [], created_at: '2026-01-01' }
}

function renderDialog() {
  return render(
    <MemoryRouter>
      <AppProvider>
        <InviteDialog
          open
          onClose={() => {}}
          groupId="g-t2d"
          groupName="Type 2 Diabetes"
        />
      </AppProvider>
    </MemoryRouter>
  )
}

describe('InviteDialog', () => {
  beforeEach(() => {
    localStorage.clear()
    searchUsers.mockReset()
    inviteToGroup.mockReset()
  })

  it('searches for members and invites a pick', async () => {
    searchUsers.mockResolvedValue([user('u-ada', 'Ada Lovelace')])
    inviteToGroup.mockResolvedValue({
      id: 'inv-9',
      group_id: 'g-t2d',
      inviter_id: 'u-me',
      invitee_id: 'u-ada',
      status: 'pending',
      created_at: '2026-01-01',
    })
    renderDialog()

    fireEvent.change(
      screen.getByRole('searchbox', { name: /search people by name/i }),
      { target: { value: 'ada' } }
    )
    fireEvent.click(screen.getByRole('button', { name: /^search$/i }))

    const inviteBtn = await screen.findByRole('button', { name: /^invite$/i })
    fireEvent.click(inviteBtn)

    await waitFor(() =>
      expect(inviteToGroup).toHaveBeenCalledWith('g-t2d', 'u-ada')
    )
    // The person shows as invited afterwards.
    expect(
      await screen.findByRole('button', { name: /invited/i })
    ).toBeDisabled()
  })

  it('shows an empty result message after a fruitless search', async () => {
    searchUsers.mockResolvedValue([])
    renderDialog()

    fireEvent.change(
      screen.getByRole('searchbox', { name: /search people by name/i }),
      { target: { value: 'zzz' } }
    )
    fireEvent.click(screen.getByRole('button', { name: /^search$/i }))

    expect(await screen.findByText(/no members found/i)).toBeInTheDocument()
  })
})
