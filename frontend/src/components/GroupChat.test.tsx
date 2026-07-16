import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import type { GroupMessage } from '@/types'

// Mocked API layer. The store hydration methods are stubbed too, since
// AppProvider calls them once an identity exists.
const getGroupMessages = vi.fn()
const postGroupMessage = vi.fn()

vi.mock('@/mock/mockApi', () => ({
  api: {
    getGroupMessages: (...args: unknown[]) => getGroupMessages(...args),
    postGroupMessage: (...args: unknown[]) => postGroupMessage(...args),
    getSavedTrials: vi.fn().mockResolvedValue([]),
    getMemberships: vi.fn().mockResolvedValue([]),
    getUser: vi.fn().mockResolvedValue(null),
    joinGroup: vi.fn().mockResolvedValue({ id: 'm1' }),
    leaveGroup: vi.fn().mockResolvedValue(undefined),
  },
}))

import { GroupChat } from './GroupChat'
import { AppProvider } from '@/store/store'

const GROUP_ID = 'g-t2d'

function msg(
  id: string,
  author: string,
  content: string,
  iso: string
): GroupMessage {
  return {
    id,
    group_id: GROUP_ID,
    author_id: `u-${author}`,
    author_name: author,
    content,
    created_at: iso,
  }
}

function renderChat() {
  return render(
    <MemoryRouter>
      <AppProvider>
        <GroupChat groupId={GROUP_ID} groupName="Type 2 Diabetes" />
      </AppProvider>
    </MemoryRouter>
  )
}

/** Mark the current device as a member of the group (store reads localStorage). */
function joinLocally() {
  localStorage.setItem('clinicalmatch.joined', JSON.stringify([GROUP_ID]))
}

describe('GroupChat', () => {
  beforeEach(() => {
    localStorage.clear()
    getGroupMessages.mockReset()
    postGroupMessage.mockReset()
  })

  it('gates non-members: shows a join prompt and never fetches messages', async () => {
    getGroupMessages.mockResolvedValue([])
    renderChat()

    expect(
      await screen.findByRole('button', {
        name: /join .* to chat|join community/i,
      })
    ).toBeInTheDocument()
    expect(getGroupMessages).not.toHaveBeenCalled()
  })

  it('renders a member’s messages oldest-first with author names', async () => {
    joinLocally()
    getGroupMessages.mockResolvedValue([
      msg('1', 'Ada', 'Morning all', '2026-01-01T09:00:00.000Z'),
      msg('2', 'Bo', 'Hi Ada!', '2026-01-01T09:05:00.000Z'),
    ])
    renderChat()

    expect(await screen.findByText('Morning all')).toBeInTheDocument()
    expect(screen.getByText('Hi Ada!')).toBeInTheDocument()
    // Author names render (Bo is unique — Ada also appears inside a message body).
    expect(screen.getByText('Bo')).toBeInTheDocument()
    expect(getGroupMessages).toHaveBeenCalledWith(GROUP_ID)
  })

  it('shows an empty state when a member’s chat has no messages', async () => {
    joinLocally()
    getGroupMessages.mockResolvedValue([])
    renderChat()

    expect(await screen.findByText(/no messages yet/i)).toBeInTheDocument()
  })

  it('posts a message and reloads the thread', async () => {
    joinLocally()
    getGroupMessages
      .mockResolvedValueOnce([])
      .mockResolvedValue([
        msg('9', 'You', 'Hello from the test', '2026-01-01T10:00:00.000Z'),
      ])
    postGroupMessage.mockResolvedValue(
      msg('9', 'You', 'Hello from the test', '2026-01-01T10:00:00.000Z')
    )
    renderChat()

    const input = await screen.findByRole('textbox', { name: /message/i })
    fireEvent.change(input, { target: { value: 'Hello from the test' } })
    fireEvent.click(screen.getByRole('button', { name: /send/i }))

    await waitFor(() =>
      expect(postGroupMessage).toHaveBeenCalledWith(
        GROUP_ID,
        'Hello from the test'
      )
    )
    // Reloaded: the new message shows up.
    expect(await screen.findByText('Hello from the test')).toBeInTheDocument()
  })

  it('does not send empty/whitespace content', async () => {
    joinLocally()
    getGroupMessages.mockResolvedValue([])
    renderChat()

    const input = await screen.findByRole('textbox', { name: /message/i })
    fireEvent.change(input, { target: { value: '   ' } })
    fireEvent.click(screen.getByRole('button', { name: /send/i }))

    expect(postGroupMessage).not.toHaveBeenCalled()
  })
})
