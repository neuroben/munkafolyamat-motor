// @vitest-environment jsdom
import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createAssignmentPreset, deleteAssignmentPreset, listAssignmentPresets } from '../api/assignmentPresets'
import { createWorkflowInstance } from '../api/createWorkflowInstances'
import { getWorkflowTemplate } from '../api/getTemplates'
import { createTestUser, renderWithRouter } from '../test/renderWithRouter'
import type { AssignmentPreset } from '../types'
import { ApiError } from '../utils/apiError'
import StartInstance from './StartInstance'

const { bela } = vi.hoisted(() => ({
  bela: { id: 'user-2', name: 'Nagy Béla', email: 'nagy.bela@example.com', isActive: true },
}))

vi.mock('../api/getTemplates', () => ({ getWorkflowTemplate: vi.fn() }))
vi.mock('../api/createWorkflowInstances', () => ({ createWorkflowInstance: vi.fn() }))
vi.mock('../api/assignmentPresets', () => ({
  listAssignmentPresets: vi.fn(),
  createAssignmentPreset: vi.fn(),
  updateAssignmentPreset: vi.fn(),
  deleteAssignmentPreset: vi.fn(),
}))
vi.mock('../api/getUsers', async (importOriginal) => ({
  ...await importOriginal<typeof import('../api/getUsers')>(),
  USERS_BY_ID: { [bela.id]: bela },
  USERS_ARRAY: [bela],
  searchDirectoryUsersSync: () => [bela],
}))

const belaSelection = { type: 'user' as const, sourceId: bela.id, sourceLabel: bela.name, actorIds: [bela.id] }

const template = {
  id: 'template-1',
  title: 'Belföldi kiküldetési kérelem',
  description: 'Belföldi szakmai út engedélyezése.',
  raw_schema_version: {
    template_raw_schema: {
      schema_json: { type: 'object', properties: {} },
      ui_schema: {},
      roles: [
        { roleName: 'beado', displayName: 'Beadó' },
        { roleName: 'vezeto', displayName: 'Vezetői jóváhagyó' },
      ],
      states: [
        { index: 0, id: 's0', label: 'Beadás', ownerRoleName: 'beado', ownerRoleNames: ['beado'] },
        { index: 1, id: 's1', label: 'Jóváhagyás', ownerRoleName: 'vezeto', ownerRoleNames: ['vezeto'] },
      ],
      defaultAssignments: { vezeto: belaSelection },
    },
  },
}

const ownPreset = {
  id: 7,
  templateId: 'template-1',
  ownerUserId: 'user-1',
  name: 'Saját jóváhagyók',
  isPublic: false,
  assignments: { vezeto: belaSelection },
} as unknown as AssignmentPreset

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(getWorkflowTemplate).mockResolvedValue(template as never)
  vi.mocked(listAssignmentPresets).mockResolvedValue([ownPreset])
  vi.mocked(createAssignmentPreset).mockResolvedValue(ownPreset)
  vi.mocked(deleteAssignmentPreset).mockResolvedValue({ deleted: 7 })
  vi.mocked(createWorkflowInstance).mockResolvedValue({ id: 'instance-1' } as never)
})

const renderPage = async () => {
  const result = renderWithRouter(
    [
      { path: '/start/:templateId', element: <StartInstance /> },
      { path: '*', element: <div>other page</div> },
    ],
    { initialEntries: ['/start/template-1'], user: createTestUser() },
  )
  await screen.findByRole('heading', { level: 1, name: template.title })
  return { ...result, user: userEvent.setup() }
}

const approverRow = () => screen.getByRole('row', { name: /Vezetői jóváhagyó/ })
const loadButton = () => screen.findByRole('button', { name: 'startInstance.presetCardTitle' })
const saveButton = () => screen.queryByRole('button', { name: 'startInstance.presetSave' })

describe('start screen', () => {
  it('shows the request, the roles and the main action, and keeps the rest closed', async () => {
    await renderPage()

    expect(screen.getByRole('row', { name: /Beadó/ })).toHaveTextContent('Teszt Elek')
    expect(approverRow()).toHaveTextContent('startInstance.assignmentTypeNone')
    expect(screen.getByRole('button', { name: 'startInstance.start' })).toBeEnabled()
    expect(await loadButton()).toHaveAttribute('aria-expanded', 'false')
    expect(screen.queryByText('Saját jóváhagyók')).not.toBeInTheDocument()
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument()
    expect(saveButton()).not.toBeInTheDocument()
  })

  it('loads a saved assignment with one click and closes the list', async () => {
    const { user } = await renderPage()
    await user.click(await loadButton())
    await user.click(screen.getByRole('button', { name: 'startInstance.presetApply: startInstance.presetAuthorDefault' }))

    expect(approverRow()).toHaveTextContent('Nagy Béla')
    expect(approverRow()).toHaveTextContent('nagy.bela@example.com')
    expect(screen.queryByText('Saját jóváhagyók')).not.toBeInTheDocument()
  })

  it('asks for a name only when the assignment is being saved', async () => {
    const { user } = await renderPage()
    await user.click(await loadButton())
    await user.click(screen.getByRole('button', { name: 'startInstance.presetApply: startInstance.presetAuthorDefault' }))
    await user.click(saveButton() as HTMLElement)
    await user.type(screen.getByLabelText('startInstance.presetNameLabel'), '  Vezetőség {Enter}')

    await waitFor(() => expect(createAssignmentPreset).toHaveBeenCalledWith({
      templateId: 'template-1',
      name: 'Vezetőség',
      isPublic: false,
      assignments: { vezeto: belaSelection },
    }))
    await waitFor(() => expect(screen.queryByRole('textbox')).not.toBeInTheDocument())
  })

  it('offers managing only for own saved assignments', async () => {
    vi.mocked(listAssignmentPresets).mockResolvedValue([{ ...ownPreset, isPublic: true }, { ...ownPreset, id: 8, ownerUserId: bela.id, name: 'Béla listája', isPublic: true }])
    const { user } = await renderPage()
    await user.click(await loadButton())

    expect(screen.getByText('Saját jóváhagyók').closest('li')).toHaveTextContent('startInstance.presetPublicSuffix')
    expect(screen.getByText('Béla listája').closest('li')).toHaveTextContent('Nagy Béla')
    expect(screen.getByText('Béla listája').closest('li')).not.toHaveTextContent('startInstance.presetPublicSuffix')

    // The app asks first, with the focus on the harmless choice.
    await user.click(screen.getByRole('button', { name: 'startInstance.presetDelete' }))
    expect(screen.getByRole('alertdialog')).toHaveTextContent('startInstance.presetDeleteShared')
    expect(within(screen.getByRole('alertdialog')).getByRole('button', { name: 'common.cancel' })).toHaveFocus()
    await user.keyboard('{Escape}')
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument()
    expect(deleteAssignmentPreset).not.toHaveBeenCalled()

    await user.click(screen.getByRole('button', { name: 'startInstance.presetDelete' }))
    await user.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: 'startInstance.presetDelete' }))
    await waitFor(() => expect(deleteAssignmentPreset).toHaveBeenCalledWith(7))
  })

  it('assigns, changes and removes a person in the dialog', async () => {
    const { user } = await renderPage()
    await user.click(within(approverRow()).getByRole('button', { name: 'startInstance.assign: Vezetői jóváhagyó' }))
    const dialog = screen.getByRole('dialog')
    expect(within(dialog).queryByRole('button', { name: 'startInstance.removeAssignment' })).not.toBeInTheDocument()
    expect(within(dialog).getByRole('button', { name: 'startInstance.assign' })).toBeDisabled()
    await user.click(within(dialog).getByRole('radio', { name: /Nagy Béla/ }))
    await user.click(within(dialog).getByRole('button', { name: 'startInstance.assign' }))
    expect(approverRow()).toHaveTextContent('Nagy Béla')

    await user.click(within(approverRow()).getByRole('button', { name: 'startInstance.changeAssignment: Vezetői jóváhagyó' }))
    await user.click(screen.getByRole('button', { name: 'startInstance.removeAssignment' }))
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(approverRow()).toHaveTextContent('startInstance.assignmentTypeNone')
  })

  it('tells why the template cannot be started', async () => {
    vi.mocked(createWorkflowInstance).mockRejectedValue(new ApiError(400, 'WORKFLOW_TEMPLATE_NOT_STARTABLE', 'No case', {
      problems: [{ code: 'STEP_NOT_VISIBLE', names: ['Jóváhagyás'] }],
    }))
    const { user } = await renderPage()
    await user.click(await loadButton())
    await user.click(screen.getByRole('button', { name: 'startInstance.presetApply: startInstance.presetAuthorDefault' }))
    await user.click(screen.getByRole('button', { name: 'startInstance.start' }))
    expect(await screen.findByText('workflowProblems.notStartable workflowProblems.stepNotVisible')).toBeInTheDocument()
  })

  it('starts the request only when every role is assigned', async () => {
    const { user, router } = await renderPage()
    await user.click(screen.getByRole('button', { name: 'startInstance.start' }))
    expect(createWorkflowInstance).not.toHaveBeenCalled()

    await user.click(await loadButton())
    await user.click(screen.getByRole('button', { name: 'startInstance.presetApply: startInstance.presetAuthorDefault' }))
    await user.click(screen.getByRole('button', { name: 'startInstance.start' }))
    await waitFor(() => expect(router.state.location.pathname).toContain('instance-1'))
    expect(createWorkflowInstance).toHaveBeenCalledWith(expect.objectContaining({
      template_id: 'template-1',
      assignments: expect.objectContaining({ vezeto: belaSelection }),
    }))
  })
})
