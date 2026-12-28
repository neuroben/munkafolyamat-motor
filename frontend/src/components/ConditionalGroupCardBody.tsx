import { useId, useMemo } from 'react'
import { FormBuilder, type CardComponent, type CardComponentProps, type Mods } from '@ginkgo-bioworks/react-json-schema-form-builder'
import { useI18n } from '../i18n/useI18n'
import { buildConditionalGroup, readConditionalGroup, type ConditionalGroup } from '../utils/conditionalGroup'

const CHILD_UI_PREFIX = 'ui:*'

const EMPTY_GROUP: ConditionalGroup = { switchKey: '', switchTitle: '', fields: {}, requiredKeys: [] }

/** Settings of a conditional group: the label of its checkbox and the fields that it shows. */
const ConditionalGroupCardBody: CardComponent = ({ parameters, onChange, mods }) => {
  const { t } = useI18n()
  const id = useId()
  const group = readConditionalGroup(parameters) ?? EMPTY_GROUP

  const nestedMods = useMemo<Mods>(
    () => ({
      ...mods,
      deactivatedFormInputs: [...(mods?.deactivatedFormInputs ?? []), ...(mods?.topLevelFormInputs ?? [])],
      // A field with the key of the checkbox would replace it.
      reservedFieldNames: [group.switchKey],
    }),
    [group.switchKey, mods],
  )

  const order = Array.isArray(parameters['ui:order']) ? (parameters['ui:order'] as string[]) : []
  const childUiSchema: Record<string, unknown> = { 'ui:order': order.filter((key) => key in group.fields) }
  const ownParameters: Record<string, unknown> = {}
  for (const [key, value] of Object.entries(parameters)) {
    if (key.startsWith(CHILD_UI_PREFIX)) {
      childUiSchema[key.slice(CHILD_UI_PREFIX.length)] = value
    } else {
      ownParameters[key] = value
    }
  }
  if ((childUiSchema['ui:order'] as string[]).length < Object.keys(group.fields).length) {
    ;(childUiSchema['ui:order'] as string[]).push('*')
  }

  const handleFieldsChange = (schemaText: string, uiSchemaText: string): void => {
    const schema = JSON.parse(schemaText) as { properties?: Record<string, unknown>; required?: string[] }
    const { 'ui:order': nextOrder, definitions: _definitions, ...nextUi } = JSON.parse(uiSchemaText) as Record<string, unknown>

    onChange({
      ...ownParameters,
      ...buildConditionalGroup({ ...group, fields: schema.properties ?? {}, requiredKeys: schema.required ?? [] }),
      'ui:order': [group.switchKey, ...(Array.isArray(nextOrder) ? nextOrder : [])],
      ...Object.fromEntries(Object.entries(nextUi).map(([key, value]) => [`${CHILD_UI_PREFIX}${key}`, value])),
    } as unknown as CardComponentProps)
  }

  return (
    <div className="d-flex flex-column gap-3">
      <div>
        <label className="form-label" htmlFor={`${id}-switch`}>{t('formBuilder.groupSwitchLabel')}</label>
        <input
          id={`${id}-switch`}
          type="text"
          className="form-control"
          // Remounted when the saved label changes, for example after an import.
          key={group.switchTitle}
          defaultValue={group.switchTitle}
          onBlur={(event) => {
            const switchTitle = event.target.value
            if (switchTitle === group.switchTitle) return
            onChange({ ...parameters, ...buildConditionalGroup({ ...group, switchTitle }) } as unknown as CardComponentProps)
          }}
        />
      </div>
      <div role="group" aria-labelledby={`${id}-fields`}>
        <div id={`${id}-fields`} className="form-label">{t('formBuilder.groupFields')}</div>
        <FormBuilder
          schema={JSON.stringify({ type: 'object', properties: group.fields, required: group.requiredKeys })}
          uischema={JSON.stringify(childUiSchema)}
          onChange={handleFieldsChange}
          mods={nestedMods}
        />
      </div>
    </div>
  )
}

export default ConditionalGroupCardBody
