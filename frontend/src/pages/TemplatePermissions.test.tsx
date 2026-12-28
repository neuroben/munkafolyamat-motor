// @vitest-environment jsdom
import { fireEvent, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { getTemplateForEditing } from '../api/getTemplates'
import { publishTemplateVersion } from '../api/publishTemplateVersion'
import { createTestUser, renderWithRouter } from '../test/renderWithRouter'
import TemplatePermissions from './TemplatePermissions'

vi.mock('../api/getTemplates', () => ({ getTemplateForEditing: vi.fn() }))
vi.mock('../api/publishTemplateVersion', () => ({ publishTemplateVersion: vi.fn() }))

const payload = {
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
    properties: { zaro_nap: { type: 'string', title: 'Befejezés' }, cel: { type: 'string', title: 'Cél' } },
  },
  ui_schema_json: { 'ui:order': ['cel', 'zaro_nap'] },
}
const rules = [
  { roleName: 'beado', stateIndex: 0, fieldKey: 'cel', permission: 'write' },
  { roleName: 'beado', stateIndex: 0, fieldKey: 'zaro_nap', permission: 'read' },
]

const HIDDEN = 'templatePermissions.permissionHidden'
const READ = 'templatePermissions.permissionRead'
const WRITE = 'templatePermissions.permissionWrite'
const MIXED = 'templatePermissions.permissionMixed'
const ALL = 'templatePermissions.allFields'

const renderPage = () =>
  renderWithRouter(
    [
      { path: '/template/:templateId', element: <p>Szerkesztő</p> },
      { path: '/template/:templateId/permission', element: <TemplatePermissions /> },
    ],
    { initialEntries: ['/template/template-1/permission'], user: createTestUser(), capabilities: ['templates:edit'] },
  )

const choose = async (user: ReturnType<typeof userEvent.setup>, cell: string, permission: string): Promise<void> => {
  await user.click(screen.getByRole('button', { name: cell }))
  await user.click(screen.getByRole('button', { name: permission }))
}

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(getTemplateForEditing).mockResolvedValue({
    id: 'template-1',
    title: 'Kiküldetés',
    raw_schema_version: {
      id: 'version-1',
      version_number: 1,
      template_raw_schema: payload,
      permission_schema: { template_id: 'template-1', field_rules: rules, role_transition_settings: [] },
    },
  } as unknown as Awaited<ReturnType<typeof getTemplateForEditing>>)
  vi.mocked(publishTemplateVersion).mockResolvedValue({ id: 'version-2', version_number: 2 })
})

describe('field permissions', () => {
  it('lists the fields in the order of the form and saves a changed permission', async () => {
    const user = userEvent.setup()
    renderPage()
    const save = await screen.findByRole('button', { name: 'templatePermissions.save' })
    expect(save).toBeDisabled()
    expect(screen.getAllByRole('rowheader').map((header) => header.textContent)).toEqual([ALL, 'Cél cel', 'Befejezés zaro_nap'])
    expect(screen.getByRole('button', { name: `${ALL}, Beadás: ${MIXED}` })).toBeInTheDocument()

    await choose(user, `Befejezés, 1. Döntés: ${HIDDEN}`, READ)
    await user.click(save)

    await waitFor(() => expect(publishTemplateVersion).toHaveBeenCalledTimes(1))
    const [, version] = vi.mocked(publishTemplateVersion).mock.calls[0]
    expect(version.permissionSchema).toMatchObject({
      field_rules: expect.arrayContaining([
        ...rules,
        { roleName: 'beado', stateIndex: 1, fieldKey: 'zaro_nap', permission: 'read' },
        { roleName: 'beado', stateIndex: 1, fieldKey: 'cel', permission: 'hidden' },
      ]),
    })
    await waitFor(() => expect(save).toBeDisabled())
  })

  it('sets every field of a step at once, for the chosen role only', async () => {
    const user = userEvent.setup()
    renderPage()
    await screen.findByRole('table')
    await choose(user, `${ALL}, Beadás: ${MIXED}`, WRITE)
    expect(screen.getByRole('button', { name: `Cél, Beadás: ${WRITE}` })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: `Befejezés, Beadás: ${WRITE}` })).toBeInTheDocument()

    expect(screen.queryByRole('checkbox')).not.toBeInTheDocument()
    await user.click(screen.getByLabelText('templatePermissions.roleLabel'))
    await user.click(screen.getByRole('button', { name: 'Vezető' }))
    expect(screen.getByRole('button', { name: `${ALL}, Beadás: ${HIDDEN}` })).toBeInTheDocument()
    expect(screen.getByRole('checkbox', { name: 'templatePermissions.allowStatusJump' })).not.toBeChecked()
  })

  it('keeps the schema closed until it is needed, and opens it when its text cannot be saved', async () => {
    const user = userEvent.setup()
    renderPage()
    const toggle = await screen.findByRole('button', { name: 'templatePermissions.previewLabel' })
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument()

    await user.click(toggle)
    const next = [{ roleName: 'beado', stateIndex: 0, fieldKey: 'cel', permission: 'read' }]
    fireEvent.change(screen.getByRole('textbox'), { target: { value: JSON.stringify(next) } })
    await user.click(screen.getByRole('button', { name: 'templatePermissions.applyJson' }))
    expect(screen.getByRole('button', { name: `Cél, Beadás: ${READ}` })).toBeInTheDocument()

    fireEvent.change(screen.getByRole('textbox'), { target: { value: '{' } })
    await user.click(toggle)
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'templatePermissions.save' }))
    expect(publishTemplateVersion).not.toHaveBeenCalled()
    expect(screen.getByRole('textbox')).toHaveValue('{')
    expect(screen.getByRole('textbox')).toHaveAccessibleDescription('templatePermissions.saveFailed')
  })

  it('tells after saving which step still has nothing to show', async () => {
    vi.mocked(publishTemplateVersion).mockResolvedValue({ id: 'version-2', version_number: 2, problems: [{ code: 'STEP_NOT_VISIBLE', names: ['Döntés'] }] })
    const user = userEvent.setup()
    renderPage()
    await screen.findByRole('button', { name: `${ALL}, Beadás: ${MIXED}` })
    await choose(user, `${ALL}, Beadás: ${MIXED}`, WRITE)
    await user.click(screen.getByRole('button', { name: 'templatePermissions.save' }))
    expect(await screen.findByText(/workflowProblems.stepNotVisible/)).toBeInTheDocument()
  })

  it('asks before leaving with unsaved changes', async () => {
    const user = userEvent.setup()
    renderPage()
    await screen.findByRole('table')
    await choose(user, `Cél, Beadás: ${WRITE}`, READ)
    await user.click(screen.getByRole('link', { name: 'common.back' }))
    await user.click(await screen.findByRole('button', { name: 'formViewer.keepEditing' }))
    expect(screen.getByRole('table')).toBeInTheDocument()

    await user.click(screen.getByRole('link', { name: 'common.back' }))
    await user.click(await screen.findByRole('button', { name: 'formViewer.discardAndLeave' }))
    expect(await screen.findByText('Szerkesztő')).toBeInTheDocument()
  })

  it('offers a way back when the template cannot be loaded', async () => {
    vi.mocked(getTemplateForEditing).mockRejectedValue(new Error('offline'))
    renderPage()
    expect(await screen.findByRole('button', { name: 'templateBuilder.backToTemplates' })).toBeInTheDocument()
    expect(screen.queryByRole('table')).not.toBeInTheDocument()
  })
})
