// @vitest-environment jsdom
import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useState } from 'react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { searchDirectoryTargetsSync, searchDirectoryUsersSync } from '../api/getUsers'
import { renderWithRouter } from '../test/renderWithRouter'
import type { RoleAssignmentSelection } from '../types'
import DirectoryAssignmentModal from './DirectoryAssignmentModal'

const { anna, bela, finance } = vi.hoisted(() => ({
  anna: { id: 'u1', name: 'Kovács Anna', email: 'anna@example.com', title: 'HR-ügyintéző' },
  bela: { id: 'u2', name: 'Nagy Béla', email: 'bela@example.com', title: '' },
  finance: { id: 'g1', type: 'group', name: 'Pénzügy', slug: 'penzugy', description: '', memberIds: ['u1', 'u2'], memberCount: 2, previewMembers: [] },
}))

vi.mock('../api/getUsers', () => ({
  USERS_BY_ID: { u1: anna, u2: bela },
  getDirectoryAssignmentTarget: () => finance,
  searchDirectoryUsersSync: vi.fn(),
  searchDirectoryTargetsSync: vi.fn(),
}))

const belaSelection: RoleAssignmentSelection = { type: 'user', sourceId: 'u2', sourceLabel: bela.name, actorIds: ['u2'] }
const onApply = vi.fn()

const Host = ({ current }: { current: RoleAssignmentSelection | null }) => {
  const [isOpen, setIsOpen] = useState(false)
  return (
    <>
      <button type="button" onClick={() => setIsOpen(true)}>open</button>
      {isOpen && (
        <DirectoryAssignmentModal
          roleLabel="Jóváhagyó"
          currentSelection={current}
          isDirectoryLoading={false}
          onClose={() => setIsOpen(false)}
          onApply={onApply}
        />
      )}
    </>
  )
}

const openDialog = async (current: RoleAssignmentSelection | null = null) => {
  const user = userEvent.setup()
  renderWithRouter([{ path: '/', element: <Host current={current} /> }])
  await user.click(screen.getByRole('button', { name: 'open' }))
  return user
}

const names = () => screen.queryAllByRole('radio').map((radio) => radio.closest('label')?.querySelector('.fw-semibold')?.textContent)
const assignButton = () => screen.getByRole('button', { name: 'startInstance.assign' })

beforeEach(() => {
  vi.clearAllMocks()
  const matches = (query: string) => (item: { name: string }) => item.name.toLowerCase().includes(query.toLowerCase())
  vi.mocked(searchDirectoryUsersSync).mockImplementation((query) => [anna, bela].filter(matches(query)) as never)
  vi.mocked(searchDirectoryTargetsSync).mockImplementation((query) => [finance].filter(matches(query)) as never)
})

describe('assignment dialog', () => {
  it('searches people and groups together and narrows them with the filters', async () => {
    const user = await openDialog()
    expect(names()).toEqual(['Kovács Anna', 'Nagy Béla', 'Pénzügy'])

    await user.click(screen.getByRole('button', { name: 'startInstance.pickerUsersTab' }))
    expect(names()).toEqual(['Kovács Anna', 'Nagy Béla'])
    await user.click(screen.getByRole('button', { name: 'startInstance.groupScopeWorkflowGroups' }))
    expect(names()).toEqual(['Pénzügy'])
    expect(searchDirectoryTargetsSync).toHaveBeenLastCalledWith('', 'group', 51)
  })

  it('lists the members of the chosen group and applies it', async () => {
    const user = await openDialog()
    await user.click(screen.getByRole('radio', { name: /Pénzügy/ }))
    expect(screen.getByText('Kovács Anna, Nagy Béla')).toBeInTheDocument()

    await user.click(assignButton())
    expect(onApply).toHaveBeenCalledWith(expect.objectContaining({ type: 'group', sourceId: 'g1', actorIds: ['u1', 'u2'] }))
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })

  it('starts with the current assignee first and has nothing to apply until it changes', async () => {
    const user = await openDialog(belaSelection)
    expect(names()[0]).toBe('Nagy Béla')
    expect(screen.getByRole('radio', { name: /Nagy Béla/ })).toBeChecked()
    expect(assignButton()).toBeDisabled()

    await user.type(screen.getByRole('searchbox'), 'anna')
    await waitFor(() => expect(names()).toEqual(['Kovács Anna']))
    expect(screen.getByText('startInstance.currentAssignment')).toBeInTheDocument()
  })

  it('says when the list is cut off or empty', async () => {
    vi.mocked(searchDirectoryUsersSync).mockImplementation((query) => (
      query ? [] : Array.from({ length: 51 }, (_, index) => ({ ...anna, id: `x${index}` }))
    ) as never)
    const user = await openDialog()
    expect(names()).toHaveLength(51) // 50 people and the group
    expect(screen.getByText('startInstance.moreResults')).toBeInTheDocument()

    await user.type(screen.getByRole('searchbox'), 'xyz')
    expect(await screen.findByText('startInstance.noUsersFound')).toBeInTheDocument()
  })

  it('takes the focus, keeps it inside, and gives it back on Escape', async () => {
    const user = await openDialog()
    expect(screen.getByRole('searchbox')).toHaveFocus()
    await user.tab({ shift: true })
    expect(screen.getByRole('button', { name: 'common.close' })).toHaveFocus()
    await user.tab({ shift: true })
    expect(screen.getByRole('button', { name: 'common.cancel' })).toHaveFocus()

    await user.keyboard('{Escape}')
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'open' })).toHaveFocus()
    expect(onApply).not.toHaveBeenCalled()
  })
})
