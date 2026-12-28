import type { FormInput } from '@ginkgo-bioworks/react-json-schema-form-builder'
import { buildConditionalGroup, CONDITIONAL_SWITCH_KEY } from '../utils/conditionalGroup'
import ConditionalGroupCardBody from './ConditionalGroupCardBody'

/** The field type of the builder for a checkbox that shows further fields. */
export const createConditionalGroupInput = (switchTitle: string): Record<string, FormInput> => ({
  conditionalGroup: {
    displayName: 'Conditional group',
    matchIf: [{ types: ['object'] }],
    defaultDataSchema: buildConditionalGroup({
      switchKey: CONDITIONAL_SWITCH_KEY,
      switchTitle,
      fields: {},
      requiredKeys: [],
    }),
    defaultUiSchema: { 'ui:order': [CONDITIONAL_SWITCH_KEY], 'ui:classNames': 'app-conditional-group' },
    type: 'object',
    cardBody: ConditionalGroupCardBody,
  },
})
