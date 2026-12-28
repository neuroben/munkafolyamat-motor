// @vitest-environment jsdom
import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { getInstanceComments } from '../api/instanceComments'
import { getWorkflowInstance } from '../api/getWorkflowInstances'
import { saveWorkflowInstanceDraft, transitionWorkflowInstance } from '../api/updateWorkflowInstances'
import { createTestUser, renderWithRouter } from '../test/renderWithRouter'
import type { WorkflowAccessContext, WorkflowInstanceViewResponse } from '../types'
import { ApiError } from '../utils/apiError'
import FormViewer from './FormViewer'

vi.mock('../api/getWorkflowInstances', () => ({ getWorkflowInstance: vi.fn(), getWorkflowInstancePrint: vi.fn() }))
vi.mock('../api/updateWorkflowInstances', () => ({ saveWorkflowInstanceDraft: vi.fn(), transitionWorkflowInstance: vi.fn() }))
vi.mock('../api/instanceComments', () => ({ getInstanceComments: vi.fn(), postInstanceComment: vi.fn() }))

const schema = {
  type: 'object',
  title: 'Kiküldetési kérelem',
  description: 'Szakmai út engedélyezése.',
  properties: { cel: { type: 'string', title: 'Úti cél' } },
}

const createView = (step: number, access: Partial<WorkflowAccessContext>): WorkflowInstanceViewResponse => ({
  instance: {
    id: 'request-1',
    created_by: 'user-1',
    date_created: '2026-12-25T17:29:30.000Z',
    current_step_index: step,
    is_closed: false,
    actors: {
      states: [
        { index: 0, name: 'Beadás', actor: ['user-1'], ownerRoleName: 'beado' },
        { index: 1, name: 'Jóváhagyás', actor: ['user-1'], ownerRoleName: 'vezeto', ownerRoleNames: ['vezeto', 'penzugy'] },
        { index: 2, name: 'Pénzügy', actor: ['user-1'], ownerRoleName: 'penzugy' },
      ],
    },
    state_history: [
      { timestamp: '2026-12-25T17:31:00.000Z', user: 'user-1', fromStateIndex: 0, toStateIndex: 0, changedFields: { cel: 'Győr' } },
      { timestamp: '2026-12-25T17:32:00.000Z', user: 'user-1', fromStateIndex: 0, toStateIndex: 1, changedFields: {} },
    ],
  },
  template: { id: 'template-1', title: schema.title, description: schema.description },
  rawSchemaVersion: { id: 'version-1', versionNumber: 1 },
  draftPayload: {
    schema_json: schema,
    ui_schema_json: {},
    roles: [
      { roleName: 'beado', displayName: 'Beadó' },
      { roleName: 'vezeto', displayName: 'Vezetői jóváhagyó' },
      { roleName: 'penzugy', displayName: 'Pénzügyi ügyintéző' },
    ],
    states: [],
  } as unknown as WorkflowInstanceViewResponse['draftPayload'],
  formData: {},
  accessContext: {
    currentStepIndex: step,
    activeRoleName: 'beado',
    assignedRoles: ['beado'],
    effectiveRoles: ['beado'],
    permissionMap: { cel: 'write' },
    canStart: false,
    canTransition: false,
    canSaveDraft: true,
    ...access,
  } as unknown as WorkflowAccessContext,
  schemaForRender: schema,
  uiSchemaForRender: {},
})

const renderPage = async (view: WorkflowInstanceViewResponse) => {
  vi.mocked(getWorkflowInstance).mockResolvedValue(view)
  const result = renderWithRouter([
    { path: '/form-view/instance/:instanceId', element: <FormViewer /> },
    { path: '/tasks', element: <h1>Tasks stub</h1> },
  ], { user: createTestUser(), initialEntries: ['/form-view/instance/request-1'] })
  await screen.findByRole('heading', { level: 1, name: schema.title })
  return result
}

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(getInstanceComments).mockResolvedValue([])
})

describe('FormViewer', () => {
  it('shows the title once and submitting as the only main action', async () => {
    const view = createView(0, { canStart: true })
    vi.mocked(transitionWorkflowInstance).mockResolvedValue(view)
    await renderPage(view)

    expect(screen.getAllByText(schema.title)).toHaveLength(1)
    expect(screen.getAllByText(schema.description)).toHaveLength(1)
    expect(screen.getByRole('button', { name: 'formViewer.save' })).not.toHaveClass('btn-primary')
    const submit = screen.getByRole('button', { name: 'formViewer.start' })
    expect(submit).toHaveClass('btn-primary')

    await userEvent.setup().click(submit)
    expect(transitionWorkflowInstance).toHaveBeenCalledWith('request-1', 'start', expect.anything())
  })

  it('lists the participants by role name and marks the current step', async () => {
    await renderPage(createView(1, {}))

    const current = screen.getAllByRole('listitem').find((item) => item.getAttribute('aria-current') === 'step')
    expect(current).toHaveTextContent('Jóváhagyás')
    // A parallel step names every responsible role.
    expect(current).toHaveTextContent('Vezetői jóváhagyó, Pénzügyi ügyintéző')
    expect(screen.queryByText(/· vezeto$/)).not.toBeInTheDocument()
  })

  it('shows both states in the history only when the state changed', async () => {
    await renderPage(createView(1, {}))
    const history = screen.getByRole('region', { name: 'instanceHistory.title' })
    const [submitted, saved] = within(history).getAllByRole('listitem')

    expect(within(submitted!).getByText('instanceHistory.transitionSubmitted')).toHaveClass('app-tone--info')
    expect(submitted).toHaveTextContent('Beadás → Jóváhagyás')
    expect(within(saved!).getByText('instanceHistory.transitionSaved')).toHaveClass('app-tone--neutral')
    expect(saved).not.toHaveTextContent('→')
    expect(within(saved!).getByRole('group')).not.toHaveAttribute('open')
  })

  it('marks unsaved changes next to the buttons and saves them', async () => {
    const view = createView(0, { canStart: true })
    vi.mocked(saveWorkflowInstanceDraft).mockResolvedValue({ ...view, formData: { cel: 'Győr' } })
    await renderPage(view)
    const user = userEvent.setup()

    expect(screen.getByRole('button', { name: 'formViewer.save' })).toBeDisabled()
    await user.type(screen.getByRole('textbox', { name: /Úti cél/ }), 'Győr')
    expect(screen.getByRole('status')).toHaveTextContent('formViewer.unsavedMessage')
    await user.click(screen.getByRole('button', { name: 'formViewer.save' }))
    await waitFor(() => expect(screen.getByRole('status')).toBeEmptyDOMElement())
    expect(saveWorkflowInstanceDraft).toHaveBeenCalledWith('request-1', { cel: 'Győr' }, null)
  })

  it('sends a request back to the chosen step using only the keyboard', async () => {
    const view = createView(2, { canTransition: true, activeRoleName: 'penzugy' })
    vi.mocked(transitionWorkflowInstance).mockResolvedValue(view)
    await renderPage(view)
    const user = userEvent.setup()

    await user.click(screen.getByRole('button', { name: 'formViewer.reject' }))
    const dialog = screen.getByRole('dialog', { name: 'formViewer.reject' })
    const comment = within(dialog).getByRole('textbox')
    expect(comment).toHaveFocus()
    await user.keyboard('Hiányos')

    await user.tab({ shift: true })
    const target = within(dialog).getByRole('button', { name: 'formViewer.rejectTargetState' })
    expect(target).toHaveFocus()
    // Escape closes the open menu first, the dialog stays.
    await user.keyboard('{Enter}{Escape}')
    expect(dialog).toBeInTheDocument()
    expect(target).toHaveFocus()
    await user.keyboard('{Enter}{ArrowDown}{ArrowUp}{Enter}')
    expect(target).toHaveFocus()
    expect(target).toHaveTextContent('Beadás')

    await user.click(within(dialog).getByRole('button', { name: 'formViewer.reject' }))
    await waitFor(() => expect(dialog).not.toBeInTheDocument())
    expect(transitionWorkflowInstance).toHaveBeenCalledWith('request-1', 'reject', expect.objectContaining({
      targetStateIndex: 0,
      comment: 'Hiányos',
    }))
  })

  it('lists the recipients of the next step separately for each responsible role', async () => {
    const view = createView(0, { canTransition: true, activeRoleName: 'vezeto' })
    const [submit, approval, finance] = (view.instance.actors as { states: Array<Record<string, unknown>> }).states
    const draftPayload = { ...view.draftPayload, role_transition_settings: [{ roleName: 'vezeto', allowStatusJump: true }] }
    const openRecipients = async (step: Record<string, unknown>) => {
      const { unmount } = await renderPage({
        ...view,
        draftPayload: draftPayload as unknown as WorkflowInstanceViewResponse['draftPayload'],
        instance: { ...view.instance, actors: { states: [submit, { ...approval, ...step }, finance] } },
      })
      await userEvent.setup().click(screen.getByRole('button', { name: 'formViewer.accept' }))
      const list = within(screen.getByRole('dialog')).getByRole('list', { name: 'formViewer.forwardTargetRecipient' })
      const items = within(list).getAllByRole('listitem').map((item) => item.textContent)
      unmount()
      return items
    }
    const firstRoleSource = { actor: ['user-1', 'user-2'], assignmentType: 'group', assignmentSourceLabel: 'Vezetők' }

    expect(await openRecipients({
      ...firstRoleSource,
      roleActors: { vezeto: ['user-1'], penzugy: ['user-2'] },
      roleAssignmentSources: { vezeto: { type: 'group', sourceLabel: 'Vezetők' }, penzugy: { type: 'user', sourceLabel: 'Tóth Eszter' } },
    })).toEqual([
      'Vezetői jóváhagyó · Vezetők (startinstance.assignmenttypegroup)user-1',
      'Pénzügyi ügyintézőuser-2',
    ])
    // An older request does not tell which role a person has, so the group of the first role is not named.
    expect(await openRecipients(firstRoleSource)).toEqual(['Vezetői jóváhagyó, Pénzügyi ügyintézőuser-1, user-2'])
  })

  describe('when someone else changed the form meanwhile', () => {
    const twoFields = {
      ...schema,
      properties: { cel: { type: 'string', title: 'Úti cél' }, keret: { type: 'string', title: 'Keret' } },
    }
    const createTwoFieldView = (
      formData: Record<string, unknown>,
      dateUpdated: string,
      access: Partial<WorkflowAccessContext> = {},
    ): WorkflowInstanceViewResponse => {
      const view = createView(2, { canTransition: true, activeRoleName: 'penzugy', permissionMap: { cel: 'write', keret: 'write' }, ...access })
      return {
        ...view,
        instance: { ...view.instance, date_updated: dateUpdated },
        draftPayload: { ...view.draftPayload, schema_json: twoFields } as unknown as WorkflowInstanceViewResponse['draftPayload'],
        schemaForRender: twoFields,
        formData,
      }
    }
    const conflict = new ApiError(409, 'WORKFLOW_CONCURRENT_MODIFICATION', 'The form was changed by someone else.')
    const field = (name: RegExp) => screen.getByRole('textbox', { name })

    it('loads the fresh form, keeps what was typed and sends the new version next time', async () => {
      await renderPage(createTwoFieldView({ cel: 'Győr', keret: '100' }, 'v1'))
      vi.mocked(getWorkflowInstance).mockResolvedValue(createTwoFieldView({ cel: 'Győr', keret: '80' }, 'v2'))
      vi.mocked(transitionWorkflowInstance).mockRejectedValueOnce(conflict)
      const user = userEvent.setup()

      await user.type(field(/Úti cél/), ' és Pécs')
      await user.click(screen.getByRole('button', { name: 'formViewer.closeAndApproveTitle' }))
      await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'formViewer.closeAndApproveTitle' }))

      await waitFor(() => expect(field(/Keret/)).toHaveValue('80'))
      expect(field(/Úti cél/)).toHaveValue('Győr és Pécs')
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
      expect(screen.queryByText('formViewer.overlappingEdits')).not.toBeInTheDocument()
      expect(transitionWorkflowInstance).toHaveBeenLastCalledWith('request-1', 'close-approve', expect.objectContaining({ expectedDateUpdated: 'v1' }))

      vi.mocked(saveWorkflowInstanceDraft).mockResolvedValue(createTwoFieldView({ cel: 'Győr és Pécs', keret: '80' }, 'v3'))
      await user.click(screen.getByRole('button', { name: 'formViewer.save' }))
      await waitFor(() => expect(saveWorkflowInstanceDraft).toHaveBeenCalledWith('request-1', { cel: 'Győr és Pécs', keret: '80' }, 'v2'))
    })

    it('shows the other value of a field that both changed, until the next save', async () => {
      await renderPage(createTwoFieldView({ cel: 'Győr' }, 'v1'))
      vi.mocked(getWorkflowInstance).mockResolvedValue(createTwoFieldView({ cel: 'Sopron' }, 'v2'))
      vi.mocked(saveWorkflowInstanceDraft).mockRejectedValueOnce(conflict)
      const user = userEvent.setup()

      await user.clear(field(/Úti cél/))
      await user.type(field(/Úti cél/), 'Pécs')
      await user.click(screen.getByRole('button', { name: 'formViewer.save' }))

      expect(await screen.findByText('formViewer.overlappingEdits')).toBeInTheDocument()
      expect(screen.getByText('Úti cél: Sopron')).toBeInTheDocument()
      expect(field(/Úti cél/)).toHaveValue('Pécs')

      vi.mocked(saveWorkflowInstanceDraft).mockResolvedValue(createTwoFieldView({ cel: 'Pécs' }, 'v3'))
      await user.click(screen.getByRole('button', { name: 'formViewer.save' }))
      await waitFor(() => expect(screen.queryByText('formViewer.overlappingEdits')).not.toBeInTheDocument())
    })

    it('shows the typed text when the field can no longer be changed', async () => {
      await renderPage(createTwoFieldView({}, 'v1'))
      vi.mocked(getWorkflowInstance).mockResolvedValue(createTwoFieldView({}, 'v2', { canSaveDraft: false, canTransition: false }))
      vi.mocked(saveWorkflowInstanceDraft).mockRejectedValueOnce(conflict)
      const user = userEvent.setup()

      await user.type(field(/Úti cél/), 'Nem javaslom')
      await user.click(screen.getByRole('button', { name: 'formViewer.save' }))

      expect(await screen.findByText('formViewer.droppedEdits')).toBeInTheDocument()
      expect(screen.getByText('Úti cél: Nem javaslom')).toBeInTheDocument()
      expect(field(/Úti cél/)).toHaveValue('')
    })

    it('keeps the comment of a refused return', async () => {
      await renderPage(createTwoFieldView({}, 'v1'))
      vi.mocked(transitionWorkflowInstance).mockRejectedValueOnce(conflict)
      const user = userEvent.setup()

      await user.click(screen.getByRole('button', { name: 'formViewer.reject' }))
      await user.keyboard('Hiányos')
      await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'formViewer.reject' }))
      await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())

      await user.click(screen.getByRole('button', { name: 'formViewer.reject' }))
      expect(within(screen.getByRole('dialog')).getByRole('textbox')).toHaveValue('Hiányos')
      await user.keyboard('{Escape}')
      await user.click(screen.getByRole('button', { name: 'formViewer.reject' }))
      expect(within(screen.getByRole('dialog')).getByRole('textbox')).toHaveValue('')
    })
  })

  it('asks before closing the request and closes the dialog on Escape', async () => {
    await renderPage(createView(2, { canTransition: true, activeRoleName: 'penzugy' }))
    const user = userEvent.setup()
    const close = screen.getByRole('button', { name: 'formViewer.closeAndApproveTitle' })

    await user.click(close)
    expect(screen.getByRole('dialog')).toHaveTextContent('formViewer.closeAndApproveConfirm')
    await user.keyboard('{Escape}')
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(close).toHaveFocus()
    expect(transitionWorkflowInstance).not.toHaveBeenCalled()
  })

  it('warns before leaving with unsaved changes', async () => {
    await renderPage(createView(0, { canStart: true }))
    const user = userEvent.setup()
    await user.type(screen.getByRole('textbox', { name: /Úti cél/ }), 'Pécs')

    await user.click(screen.getByRole('link', { name: 'formViewer.backToTasks' }))
    await user.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: 'formViewer.keepEditing' }))
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument()
    expect(screen.getByRole('textbox', { name: /Úti cél/ })).toHaveValue('Pécs')

    await user.click(screen.getByRole('link', { name: 'formViewer.backToTasks' }))
    await user.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: 'formViewer.discardAndLeave' }))
    expect(await screen.findByText('Tasks stub')).toBeInTheDocument()
  })
})
