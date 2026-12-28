// @vitest-environment jsdom
import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createWorkflowTemplateWithVersion } from '../api/createTemplate'
import { getTemplateForEditing } from '../api/getTemplates'
import { publishTemplateVersion } from '../api/publishTemplateVersion'
import { createTestUser, renderWithRouter } from '../test/renderWithRouter'
import TemplateBuilder from './TemplateBuilder'

vi.mock('../api/getTemplates', () => ({ getTemplateForEditing: vi.fn() }))
vi.mock('../api/publishTemplateVersion', () => ({ publishTemplateVersion: vi.fn() }))
vi.mock('../api/createTemplate', () => ({ createWorkflowTemplateWithVersion: vi.fn() }))

const rules = [{ roleName: 'jovahagyo', stateIndex: 1, fieldKey: 'zaro_nap', permission: 'read' }]
const savedPayload = {
  roles: [
    { roleName: 'beado', displayName: 'Beadó', cardinality: 'single', required: true },
    { roleName: 'jovahagyo', displayName: 'Vezető', cardinality: 'single', required: true },
  ],
  states: [
    { index: 0, name: 'Beadás', actor: '', ownerRoleName: 'beado', ownerRoleNames: ['beado'] },
    { index: 1, name: 'Döntés', actor: '', ownerRoleName: 'jovahagyo', ownerRoleNames: ['jovahagyo'] },
  ],
  schema_json: {
    type: 'object',
    title: 'Kiküldetés',
    properties: { cel: { type: 'string', title: 'Cél' }, zaro_nap: { type: 'string', format: 'date', title: 'Befejezés' } },
  },
  ui_schema_json: { 'ui:order': ['cel', 'zaro_nap'] },
}

const renderPage = (path: string) =>
  renderWithRouter(
    [
      { path: '/', element: <p>Lista</p> },
      { path: '/template/new', element: <TemplateBuilder /> },
      { path: '/template/:templateId', element: <TemplateBuilder /> },
    ],
    { initialEntries: [path], user: createTestUser(), capabilities: ['templates:edit'] },
  )

const openField = async (user: ReturnType<typeof userEvent.setup>, name: string): Promise<HTMLElement> => {
  const card = screen.getByRole('button', { name: new RegExp(`^${name}`), expanded: false }).closest<HTMLElement>('[data-testid="card-container"]')!
  await user.click(within(card).getByRole('button', { expanded: false }))
  return card
}

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(getTemplateForEditing).mockResolvedValue({
    id: 'template-1',
    title: 'Kiküldetés',
    raw_schema_version: { id: 'version-1', version_number: 1, template_raw_schema: savedPayload, permission_schema: { field_rules: rules } },
  } as unknown as Awaited<ReturnType<typeof getTemplateForEditing>>)
  vi.mocked(publishTemplateVersion).mockResolvedValue({ id: 'version-2', version_number: 2 })
  vi.mocked(createWorkflowTemplateWithVersion).mockResolvedValue({ id: 'template-1', initialVersionId: 'version-1', versionNumber: 0 })
})

describe('template editor', () => {
  it('keeps the saved key of a renamed field and its permission rules', async () => {
    const user = userEvent.setup()
    renderPage('/template/template-1')
    const save = await screen.findByRole('button', { name: 'templateBuilder.saveVersion' })
    expect(save).toBeDisabled()

    const card = await openField(user, 'Befejezés')
    const name = within(card).getByLabelText('templateBuilder.displayName')
    await user.click(name)
    await user.tab()
    expect(save).toBeDisabled()

    await user.clear(name)
    await user.type(name, 'Utolsó nap')
    await user.tab()
    expect(screen.getByText('zaro_nap')).toBeInTheDocument()

    await user.click(save)
    await waitFor(() => expect(publishTemplateVersion).toHaveBeenCalledTimes(1))
    const [, payload] = vi.mocked(publishTemplateVersion).mock.calls[0]
    expect((payload.templateRawSchema as typeof savedPayload).schema_json.properties.zaro_nap.title).toBe('Utolsó nap')
    expect(payload.permissionSchema).toMatchObject({ field_rules: expect.arrayContaining(rules) })
    await waitFor(() => expect(save).toBeDisabled())
  })

  it('opens an inserted field, and its key follows the name until the first save', async () => {
    const user = userEvent.setup()
    renderPage('/template/template-1')
    await user.click(await screen.findByRole('button', { name: 'templateBuilder.insertField' }))

    const [, inserted] = screen.getAllByTestId('card-container')
    const name = within(inserted).getByLabelText('templateBuilder.displayName')
    await user.clear(name)
    await user.type(name, 'Költséghely kódja')
    await user.tab()
    expect(screen.getByText('koltseghely-kodja')).toBeInTheDocument()
    // The card is not rebuilt, so the click that left the input is not lost.
    expect(name).toBeInTheDocument()
  })

  it('builds a conditional group that keeps its shape after reloading', async () => {
    const user = userEvent.setup()
    const view = renderPage('/template/template-1')
    await user.click(await screen.findByRole('button', { name: /templateBuilder.addField/ }))
    const card = screen.getAllByTestId('card-container').at(-1)!
    const title = within(card).getByLabelText('templateBuilder.displayName')
    await user.clear(title)
    await user.type(title, 'Eszközigény')
    await user.click(within(card).getByLabelText('formBuilder.inputType'))
    await user.click(await screen.findByRole('button', { name: 'formBuilder.inputTypeConditionalGroup' }))

    const group = () => screen.getAllByTestId('card-container').find((item) => within(item).queryByLabelText('formBuilder.groupSwitchLabel'))!
    const label = within(group()).getByLabelText('formBuilder.groupSwitchLabel')
    await user.clear(label)
    await user.type(label, 'Kérek eszközt')
    const fields = () => within(group()).getByRole('group', { name: 'formBuilder.groupFields' })
    await user.click(within(fields()).getByRole('button', { name: /templateBuilder.addField/ }))
    const childTitle = within(fields()).getByLabelText('templateBuilder.displayName')
    await user.clear(childTitle)
    await user.type(childTitle, 'Laptop')
    await user.click(within(fields()).getByLabelText('formBuilder.inputType'))
    // Permission rules know one level only.
    expect(screen.queryByRole('button', { name: 'formBuilder.inputTypeConditionalGroup' })).not.toBeInTheDocument()
    await user.click(await screen.findByRole('button', { name: 'formBuilder.inputTypeCheckbox' }))

    // The preview shows the field only while the checkbox is ticked.
    const preview = within(screen.getByRole('region', { name: /templateBuilder.previewTitle/ }))
    expect(preview.queryByRole('checkbox', { name: 'Laptop' })).not.toBeInTheDocument()
    await user.click(preview.getByRole('checkbox', { name: 'Kérek eszközt' }))
    expect(await preview.findByRole('checkbox', { name: 'Laptop' })).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'templateBuilder.saveVersion' }))
    await waitFor(() => expect(publishTemplateVersion).toHaveBeenCalledTimes(1))
    const [, payload] = vi.mocked(publishTemplateVersion).mock.calls[0]
    const saved = payload.templateRawSchema as typeof savedPayload
    expect((saved.schema_json.properties as Record<string, unknown>).eszkozigeny).toMatchObject({
      type: 'object',
      title: 'Eszközigény',
      properties: { enabled: { type: 'boolean', title: 'Kérek eszközt' } },
      dependencies: { enabled: { oneOf: [{ properties: { enabled: { enum: [true] }, laptop: { type: 'boolean', title: 'Laptop' } } }, {}] } },
    })
    expect(saved.ui_schema_json).toMatchObject({ eszkozigeny: { 'ui:order': ['enabled', 'laptop'] } })

    view.unmount()
    vi.mocked(getTemplateForEditing).mockResolvedValue({
      id: 'template-1',
      title: 'Kiküldetés',
      raw_schema_version: { id: 'version-2', version_number: 2, template_raw_schema: saved, permission_schema: payload.permissionSchema },
    } as unknown as Awaited<ReturnType<typeof getTemplateForEditing>>)
    renderPage('/template/template-1')
    expect(await screen.findByRole('button', { name: 'templateBuilder.saveVersion' })).toBeDisabled()
    await openField(user, 'Eszközigény')
    expect(within(fields()).getByText('Laptop')).toBeInTheDocument()
    expect(screen.queryByText('formBuilder.unsupportedFeatures')).not.toBeInTheDocument()
  })

  it('builds a checkbox group whose answers can be ticked together', async () => {
    const user = userEvent.setup()
    const view = renderPage('/template/template-1')
    await user.click(await screen.findByRole('button', { name: /templateBuilder.addField/ }))
    const card = () => within(screen.getAllByTestId('card-container').at(-1)!)
    await user.clear(card().getByLabelText('templateBuilder.displayName'))
    await user.type(card().getByLabelText('templateBuilder.displayName'), 'Célpontok')
    await user.click(card().getByLabelText('formBuilder.inputType'))
    await user.click(await screen.findByRole('button', { name: 'formBuilder.inputTypeCheckboxGroup' }))
    for (const value of ['Athén', 'Bukarest']) {
      await user.click(card().getByRole('button', { name: 'formBuilder.addPossibleValueAria' }))
      await user.type(card().getAllByPlaceholderText('formBuilder.possibleValuePlaceholder').at(-1)!, value)
    }

    const preview = within(screen.getByRole('region', { name: /templateBuilder.previewTitle/ }))
    await user.click(await preview.findByRole('checkbox', { name: 'Athén' }))
    await user.click(preview.getByRole('checkbox', { name: 'Bukarest' }))
    expect(preview.getByRole('checkbox', { name: 'Athén' })).toBeChecked()
    expect(preview.getByRole('checkbox', { name: 'Bukarest' })).toBeChecked()

    await user.click(screen.getByRole('button', { name: 'templateBuilder.saveVersion' }))
    // The new field has no rule yet, and the other one is hidden from everyone too.
    expect((await screen.findAllByText(/templateBuilder.fieldsHiddenFromEveryone/)).length).toBeGreaterThan(0)
    const [, payload] = vi.mocked(publishTemplateVersion).mock.calls[0]
    const saved = payload.templateRawSchema as typeof savedPayload
    expect((saved.schema_json.properties as Record<string, unknown>).celpontok).toMatchObject({
      type: 'array', title: 'Célpontok', items: { type: 'string', enum: ['Athén', 'Bukarest'] }, uniqueItems: true,
    })
    expect(saved.ui_schema_json).toMatchObject({ celpontok: { 'ui:widget': 'checkboxes' } })

    view.unmount()
    vi.mocked(getTemplateForEditing).mockResolvedValue({
      id: 'template-1',
      title: 'Kiküldetés',
      raw_schema_version: { id: 'version-2', version_number: 2, template_raw_schema: saved, permission_schema: payload.permissionSchema },
    } as unknown as Awaited<ReturnType<typeof getTemplateForEditing>>)
    renderPage('/template/template-1')
    expect(await screen.findByText('formBuilder.inputTypeCheckboxGroup')).toBeInTheDocument()
    expect(screen.queryByText('formBuilder.unsupportedFeatures')).not.toBeInTheDocument()
  })

  it('names what keeps the saved template from being started', async () => {
    vi.mocked(publishTemplateVersion).mockResolvedValue({
      id: 'version-2', version_number: 2, problems: [{ code: 'STEP_NOT_VISIBLE', names: ['Döntés'] }],
    })
    const user = userEvent.setup()
    renderPage('/template/template-1')
    await user.click(await screen.findByRole('button', { name: /templateBuilder.addField/ }))
    await user.click(screen.getByRole('button', { name: 'templateBuilder.saveVersion' }))
    expect((await screen.findAllByText(/workflowProblems.notStartable workflowProblems.stepNotVisible/)).length).toBeGreaterThan(0)
  })

  it('does not offer the submitter as the owner of a later step', async () => {
    const user = userEvent.setup()
    renderPage('/template/template-1')
    await user.click(await screen.findByRole('button', { name: 'templateBuilder.editRow: Döntés' }))
    const owners = within(screen.getByRole('group', { name: 'templateBuilder.stepOwners: Döntés' }))
    expect(owners.getAllByRole('checkbox')).toHaveLength(1)
    expect(owners.getByRole('checkbox', { name: 'Vezető' })).toBeChecked()
  })

  it('refuses to save a choice field without options', async () => {
    const user = userEvent.setup()
    renderPage('/template/template-1')
    await user.click(await screen.findByRole('button', { name: /templateBuilder.addField/ }))
    const card = within(screen.getAllByTestId('card-container').at(-1)!)
    await user.click(card.getByLabelText('formBuilder.inputType'))
    await user.click(await screen.findByRole('button', { name: 'formBuilder.inputTypeCheckboxGroup' }))

    await user.click(screen.getByRole('button', { name: 'templateBuilder.saveVersion' }))
    expect(await screen.findByText(/templateBuilder.optionsInvalid/)).toBeInTheDocument()
    expect(publishTemplateVersion).not.toHaveBeenCalled()
  })

  it('gives the saved key to a replacement that was added before the old field was deleted', async () => {
    const user = userEvent.setup()
    renderPage('/template/template-1')
    await user.click(await screen.findByRole('button', { name: /templateBuilder.addField/ }))
    const card = within(screen.getAllByTestId('card-container').at(-1)!)
    await user.clear(card.getByLabelText('templateBuilder.displayName'))
    await user.type(card.getByLabelText('templateBuilder.displayName'), 'Cél')
    await user.click(within((await screen.findAllByTestId('card-container'))[0]).getByRole('button', { expanded: false }))
    await user.click(screen.getAllByRole('button', { name: 'formBuilder.delete: Cél' })[0])
    await user.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: 'formBuilder.delete' }))

    await user.click(screen.getByRole('button', { name: 'templateBuilder.saveVersion' }))
    await waitFor(() => expect(publishTemplateVersion).toHaveBeenCalledTimes(1))
    const [, payload] = vi.mocked(publishTemplateVersion).mock.calls[0]
    expect((payload.templateRawSchema as typeof savedPayload).ui_schema_json['ui:order']).toEqual(['zaro_nap', 'cel'])
  })

  it('does not keep a conditional group required, or offer it inside a section', async () => {
    const user = userEvent.setup()
    vi.mocked(getTemplateForEditing).mockResolvedValue({
      id: 'template-1',
      title: 'Kiküldetés',
      raw_schema_version: {
        id: 'version-1',
        version_number: 1,
        template_raw_schema: {
          ...savedPayload,
          schema_json: {
            type: 'object',
            required: ['cel'],
            properties: {
              cel: { type: 'string', title: 'Cél' },
              resz: { type: 'object', title: 'Rész', properties: { belso: { type: 'string', title: 'Belső' } } },
            },
          },
          ui_schema_json: { 'ui:order': ['cel', 'resz'] },
        },
        permission_schema: { field_rules: [{ ...rules[0], fieldKey: 'cel' }] },
      },
    } as unknown as Awaited<ReturnType<typeof getTemplateForEditing>>)
    renderPage('/template/template-1')
    await screen.findByRole('button', { name: 'templateBuilder.saveVersion' })
    await user.click(screen.getByRole('button', { name: /^Rész/, expanded: false }))
    const inner = await openField(user, 'Belső')
    await user.click(within(inner).getByLabelText('formBuilder.inputType'))
    expect(await screen.findByRole('button', { name: 'formBuilder.inputTypeDate' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'formBuilder.inputTypeConditionalGroup' })).not.toBeInTheDocument()
    await user.keyboard('{Escape}')

    await user.click(within(await openField(user, 'Cél')).getByLabelText('formBuilder.inputType'))
    await user.click(await screen.findByRole('button', { name: 'formBuilder.inputTypeConditionalGroup' }))
    await user.click(screen.getByRole('button', { name: 'templateBuilder.saveVersion' }))
    await waitFor(() => expect(publishTemplateVersion).toHaveBeenCalledTimes(1))
    const [, payload] = vi.mocked(publishTemplateVersion).mock.calls[0]
    expect((payload.templateRawSchema as { schema_json: { required?: string[] } }).schema_json.required).toEqual([])
  })

  it('lowers the number of required approvals together with the owners', async () => {
    const user = userEvent.setup()
    vi.mocked(getTemplateForEditing).mockResolvedValue({
      id: 'template-1',
      title: 'Kiküldetés',
      raw_schema_version: {
        id: 'version-1',
        version_number: 1,
        template_raw_schema: {
          ...savedPayload,
          states: [
            savedPayload.states[0],
            { ...savedPayload.states[1], ownerRoleNames: ['jovahagyo', 'beado'], completionPolicy: { mode: 'at-least', threshold: 2 } },
          ],
        },
        permission_schema: { field_rules: rules },
      },
    } as unknown as Awaited<ReturnType<typeof getTemplateForEditing>>)
    renderPage('/template/template-1')
    expect(await screen.findByText('templateBuilder.policyAtLeastSummary')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'templateBuilder.editRow: Döntés' }))
    await user.hover(screen.getByLabelText('templateBuilder.completionPolicyHelp'))
    expect(screen.getByRole('tooltip')).toHaveTextContent('templateBuilder.completionPolicyHelp')
    const owner = screen.getByRole('checkbox', { name: 'Vezető' })
    await user.click(owner)
    await user.click(owner)
    // Replacing an owner does not weaken the rule.
    expect(screen.getByRole('spinbutton', { name: 'templateBuilder.completionPolicyLabel' })).toHaveValue(2)
    await user.click(owner)
    await user.click(screen.getByRole('button', { name: 'templateBuilder.saveVersion' }))

    await waitFor(() => expect(publishTemplateVersion).toHaveBeenCalledTimes(1))
    const [, payload] = vi.mocked(publishTemplateVersion).mock.calls[0]
    expect((payload.templateRawSchema as typeof savedPayload).states[1]).toMatchObject({
      ownerRoleNames: ['beado'], completionPolicy: { mode: 'at-least', threshold: 1 },
    })
  })

  it('opens the settings of a field in a reachable dialog', async () => {
    const user = userEvent.setup()
    renderPage('/template/template-1')
    await screen.findByRole('button', { name: 'templateBuilder.saveVersion' })
    await user.click(within(await openField(user, 'Cél')).getByRole('button', { name: 'formBuilder.additionalSettings' }))
    expect(screen.getByRole('dialog').parentElement).toBe(document.body)
    expect(screen.getByRole('button', { name: 'formBuilder.done' })).toBeEnabled()
    expect(screen.queryByText('formBuilder.addDependency')).not.toBeInTheDocument()
  })

  it('gives a new role a valid identifier and creates the template', async () => {
    const user = userEvent.setup()
    renderPage('/template/new')
    await user.type(await screen.findByLabelText('templateBuilder.templateName'), 'Új sablon')
    await user.click(screen.getByRole('button', { name: 'templateBuilder.addRole' }))
    await user.keyboard('Jóváhagyó vezető{Enter}')
    await user.click(screen.getByRole('button', { name: 'templateBuilder.addStep' }))
    await user.type(screen.getByLabelText('templateBuilder.stepName (1.)'), 'Döntés')
    await user.click(screen.getByRole('checkbox', { name: 'Jóváhagyó vezető' }))
    // A finished step is a plain row, like a finished role.
    await user.click(screen.getByRole('button', { name: 'formBuilder.done: Döntés' }))
    expect(screen.queryByLabelText('templateBuilder.stepName (1.)')).not.toBeInTheDocument()
    expect(screen.getAllByRole('cell', { name: 'Jóváhagyó vezető' })).toHaveLength(2)
    await user.click(screen.getByRole('button', { name: 'templateBuilder.saveTemplate' }))

    await waitFor(() => expect(createWorkflowTemplateWithVersion).toHaveBeenCalledTimes(1))
    const [payload] = vi.mocked(createWorkflowTemplateWithVersion).mock.calls[0]
    expect(payload.templateRawSchema).toMatchObject({
      roles: [{ roleName: 'beado' }, { roleName: 'jovahagyo-vezeto', displayName: 'Jóváhagyó vezető' }],
      states: [{}, { name: 'Döntés', ownerRoleNames: ['jovahagyo-vezeto'] }],
    })
    // The saved template opens for editing without asking about unsaved changes.
    expect(await screen.findByRole('button', { name: 'templateBuilder.saveVersion' })).toBeInTheDocument()
  })

  it('removes a deleted role from the steps, and warns before leaving', async () => {
    const user = userEvent.setup()
    renderPage('/template/template-1')
    await user.click(await screen.findByRole('button', { name: 'templateBuilder.deleteRoleTitle: Vezető' }))
    await user.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: 'formBuilder.delete' }))
    expect(screen.queryByText('Vezető')).not.toBeInTheDocument()
    expect(screen.getByText('startInstance.assignmentTypeNone')).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'common.cancel' }))
    await user.click(await screen.findByRole('button', { name: 'formViewer.discardAndLeave' }))
    expect(await screen.findByText('Lista')).toBeInTheDocument()
  })

  it('does not show an empty editor when the template cannot be loaded', async () => {
    vi.mocked(getTemplateForEditing).mockRejectedValue(new Error('offline'))
    renderPage('/template/template-1')
    expect(await screen.findByText('templateBuilder.loadFailedHint')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'templateBuilder.saveVersion' })).not.toBeInTheDocument()
  })
})
