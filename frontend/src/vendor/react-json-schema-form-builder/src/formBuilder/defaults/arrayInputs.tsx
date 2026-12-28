// Modified for Munkafolyamat-motor. Original: @ginkgo-bioworks/react-json-schema-form-builder 4.1.0,
// Copyright 2020-2026 Ginkgo Bioworks, Inc., Apache License 2.0 (see the LICENSE file of this package).
﻿import React, { useState } from 'react';
import {
  excludeKeys,
  generateElementComponentsFromSchemas,
  generateCategoryHash,
} from '../utils';
import Card from '../Card';
import Section from '../Section';
import FBCheckbox from '../FBCheckbox';
import shortAnswerInputs from './shortAnswerInputs';
import longAnswerInputs from './longAnswerInputs';
import numberInputs from './numberInputs';
import defaultInputs from './defaultInputs';
import { getRandomId } from '../utils';
import type { FormInput, CardComponent, CardComponentProps } from '../types';
import { useI18n } from '../../../../../i18n/useI18n';

const CardArrayParameterInputs: CardComponent = ({ parameters, onChange }) => {
  const { t } = useI18n();

  return (
    <div className='d-flex flex-column gap-3'>
      <div>
        <label className='form-label fw-semibold small'>{t('formBuilder.minItems')}</label>
        <input
          className='form-control form-control-sm'
          value={parameters.minItems || ''}
          placeholder='2'
          type='number'
          onChange={(ev) => {
            onChange({
              ...parameters,
              minItems: parseInt(ev.target.value, 10),
            });
          }}
        />
      </div>

      <div>
        <label className='form-label fw-semibold small'>{t('formBuilder.maxItems')}</label>
        <input
          className='form-control form-control-sm'
          value={parameters.maxItems || ''}
          placeholder='2'
          type='number'
          onChange={(ev) => {
            onChange({
              ...parameters,
              maxItems: parseInt(ev.target.value, 10),
            });
          }}
        />
      </div>
    </div>
  );
};

const InnerCard: CardComponent = ({ parameters, onChange, mods }) => {
  const { t } = useI18n();
  const [elementId] = useState(getRandomId);
  const newDataProps: { [key: string]: any } = {};
  const newUiProps: { [key: string]: any } = {};
  const allFormInputs = excludeKeys(
    Object.assign({}, defaultFormInputs, (mods && mods.customFormInputs) || {}),
    [...(mods?.deactivatedFormInputs ?? []), ...(mods?.topLevelFormInputs ?? [])],
  );

  Object.keys(parameters).forEach((propName: string) => {
    if (propName.startsWith('ui:*')) {
      newUiProps[propName.substring(4)] =
        parameters[propName as keyof CardComponentProps];
    } else if (propName.startsWith('ui:')) {
      newUiProps[propName] = parameters[propName as keyof CardComponentProps];
    } else if (!['name', 'required'].includes(propName)) {
      newDataProps[propName] = parameters[propName as keyof CardComponentProps];
    }
  });

  const definitionData = parameters.definitionData
    ? parameters.definitionData
    : {};
  const definitionUi = parameters.definitionUi ? parameters.definitionUi : {};
  const normalizedItems =
    newDataProps.items && typeof newDataProps.items === 'object'
      ? newDataProps.items
      : { type: 'string', default: '' };
  const normalizedItemSchema =
    normalizedItems.type ||
    normalizedItems.$ref ||
    normalizedItems.properties ||
    normalizedItems.items
      ? normalizedItems
      : { ...normalizedItems, type: 'string', default: '' };
  const [cardOpen, setCardOpen] = React.useState(
    normalizedItemSchema.type === 'object',
  );

  React.useEffect(() => {
    if (normalizedItemSchema.type === 'object') {
      setCardOpen(true);
    }
  }, [normalizedItemSchema.type]);

  if (parameters.type !== 'array') {
    return <div className='text-danger small'>{t('formBuilder.invalidArrayType')}</div>;
  }
  return (
    <>
      <FBCheckbox
        onChangeValue={() => {
          if (normalizedItemSchema.type === 'object') {
            onChange({
              ...parameters,
              items: {
                ...normalizedItemSchema,
                type: 'string',
              },
            });
          } else {
            onChange({
              ...parameters,
              items: {
                ...normalizedItemSchema,
                type: 'object',
              },
            });
          }
        }}
        isChecked={normalizedItemSchema.type === 'object'}
        label={t('formBuilder.section')}
      />
      {generateElementComponentsFromSchemas({
        schemaData: { properties: { item: normalizedItemSchema } },
        uiSchemaData: { item: newUiProps.items },
        onChange: (schema, uischema) => {
          const nextItemSchema =
            schema.properties && schema.properties.item
              ? schema.properties.item
              : { type: 'string', default: '' };

          onChange({
            ...parameters,
            items: nextItemSchema,
            'ui:*items': uischema.item || {},
          });
        },
        path: elementId,
        definitionData,
        definitionUi,
        hideKey: true,
        cardOpenArray: [cardOpen],
        setCardOpenArray: (updater) => {
          const newArr =
            typeof updater === 'function' ? updater([cardOpen]) : updater;
          setCardOpen(newArr[0]);
        },
        allFormInputs,
        mods,
        categoryHash: generateCategoryHash(allFormInputs),
        Card: (props) => <Card {...props} showObjectNameInput={false} />,
        Section,
      })}
    </>
  );
};

function getInnerCardComponent(): CardComponent {
  return InnerCard;
}

const defaultFormInputs: { [key: string]: FormInput } = {
  ...defaultInputs,
  ...shortAnswerInputs,
  ...longAnswerInputs,
  ...numberInputs,
};
defaultFormInputs.array = {
  displayName: 'Array',
  matchIf: [
    {
      types: ['array'],
    },
  ],
  defaultDataSchema: {
    items: { type: 'object', properties: {} },
  },
  defaultUiSchema: {},
  type: 'array',
  cardBody: getInnerCardComponent(),
  modalBody: CardArrayParameterInputs,
};

const ArrayInputs: { [key: string]: FormInput } = {
  array: {
    displayName: 'Array',
    matchIf: [
      {
        types: ['array'],
      },
    ],
    defaultDataSchema: {
      items: { type: 'object', properties: {} },
    },
    defaultUiSchema: {},
    type: 'array',
    cardBody: getInnerCardComponent(),
    modalBody: CardArrayParameterInputs,
  },
};

export default ArrayInputs;
