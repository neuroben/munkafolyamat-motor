// @vitest-environment jsdom
import Form from '@rjsf/react-bootstrap'
import type { RJSFSchema } from '@rjsf/utils'
import validator from '@rjsf/validator-ajv8'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import { FORM_LIST_TEMPLATES } from '../utils/formListTemplates'

vi.mock('../i18n/useI18n', () => ({
  useI18n: () => ({ t: (key: string, params?: object) => [key, ...Object.values(params ?? {})].join(' ') }),
}))

const schema: RJSFSchema = {
  type: 'object',
  properties: {
    tetelek: { type: 'array', title: 'Tételek', items: { type: 'object', properties: {
      nev: { type: 'string', title: 'Megnevezés' },
      reszek: { type: 'array', title: 'Alkatrészek', items: { type: 'object', properties: { kod: { type: 'string', title: 'Kód' } } } },
    } } },
    szavak: { type: 'array', title: 'Kulcsszavak', items: { type: 'string' } },
  },
  required: ['tetelek'],
}

const renderForm = (formData: object, uiSchema = {}) =>
  render(<Form schema={schema} uiSchema={uiSchema} formData={formData} validator={validator} templates={FORM_LIST_TEMPLATES} />)

const names = () => screen.queryAllByRole<HTMLInputElement>('textbox', { name: 'Megnevezés' }).map((input) => input.value)

describe('list in a form', () => {
  it('adds, moves and deletes items', async () => {
    const user = userEvent.setup()
    renderForm({ tetelek: [{ nev: 'Monitor' }, { nev: 'Szék' }] })

    const first = () => within(screen.getByRole('group', { name: 'formList.itemName 1' }))
    expect(first().getByRole('button', { name: /formList.moveUp/ })).toBeDisabled()
    await user.click(first().getByRole('button', { name: /formList.moveDown/ }))
    expect(names()).toEqual(['Szék', 'Monitor'])

    await user.click(screen.getByRole('button', { name: 'formList.addTo Tételek' }))
    expect(names()).toEqual(['Szék', 'Monitor', ''])

    await user.click(first().getByRole('button', { name: /common.delete/ }))
    expect(names()).toEqual(['Monitor', ''])
  })

  it('numbers the items of an inner list under the outer item', async () => {
    const user = userEvent.setup()
    renderForm({ tetelek: [{ nev: 'Monitor', reszek: [] }, { nev: 'Szék', reszek: [{ kod: 'A' }] }] })
    const second = within(screen.getByRole('group', { name: 'formList.itemName 2' }))
    await user.click(second.getByRole('button', { name: 'formList.addTo Alkatrészek' }))
    expect(second.getByRole('group', { name: 'formList.itemName 2.2' })).toBeInTheDocument()
    expect(screen.queryByRole('group', { name: 'formList.itemName 1.1' })).not.toBeInTheDocument()

    await user.click(second.getByRole('button', { name: 'common.delete: formList.itemName 2.1' }))
    expect(second.getAllByRole('textbox', { name: 'Kód' })).toHaveLength(1)
    expect(names()).toEqual(['Monitor', 'Szék'])
  })

  it('needs no arrows for a single item and keeps a name for single values', () => {
    renderForm({ tetelek: [{ nev: 'Monitor' }], szavak: ['űrlap'] })
    expect(screen.queryByRole('button', { name: /formList.move/ })).not.toBeInTheDocument()
    expect(screen.getByRole('textbox', { name: /Kulcsszavak-1/ })).toHaveValue('űrlap')
  })

  it('has no buttons when the list is only readable', () => {
    renderForm({ tetelek: [{ nev: 'Monitor' }], szavak: [] }, { tetelek: { 'ui:readonly': true }, szavak: { 'ui:disabled': true } })
    expect(names()).toEqual(['Monitor'])
    // The empty inner list of the item, and the empty list of words.
    expect(screen.getAllByText('formList.empty')).toHaveLength(2)
    expect(screen.queryByRole('button', { name: /formList|common.delete/ })).not.toBeInTheDocument()
  })
})
