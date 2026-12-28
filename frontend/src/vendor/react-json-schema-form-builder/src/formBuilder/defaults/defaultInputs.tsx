// Modified for Munkafolyamat-motor. Original: @ginkgo-bioworks/react-json-schema-form-builder 4.1.0,
// Copyright 2020-2026 Ginkgo Bioworks, Inc., Apache License 2.0 (see the LICENSE file of this package).
import React from 'react';
import FBCheckbox from '../FBCheckbox';
import CardEnumOptions from '../CardEnumOptions';
import type { FormInput, CardComponent, CardComponentProps } from '../types';
import { useI18n } from '../../../../../i18n/useI18n';

// specify the inputs required for a string type object
export const CardDefaultParameterInputs: CardComponent = () => <div />;

const getInputCardBodyComponent = ({ type }: { type: string }) =>
  function InputCardBodyComponent({
    parameters,
    onChange,
  }: {
    parameters: CardComponentProps;
    onChange: (newParams: CardComponentProps) => void;
  }) {
    const { t } = useI18n();
    return (
      <>
        <label className='form-label fw-semibold small'>{t('formBuilder.defaultValue')}</label>
        <input
          className='form-control form-control-sm'
          value={(parameters.default || '') as string | number}
          placeholder={t('formBuilder.defaultPlaceholder')}
          type={type}
          onChange={(ev) =>
            onChange({ ...parameters, default: ev.target.value })
          }
        />
      </>
    );
  };

const Checkbox: CardComponent = ({ parameters, onChange }) => {
  const { t } = useI18n();
  return (
    <FBCheckbox
      onChangeValue={() => {
        onChange({
          ...parameters,
          default: parameters.default ? parameters.default !== true : true,
        });
      }}
      isChecked={parameters.default ? parameters.default === true : false}
      label={t('formBuilder.defaultPlaceholder')}
    />
  );
};

function MultipleChoice({
  parameters,
  onChange,
}: {
  parameters: CardComponentProps;
  onChange: (newParams: CardComponentProps) => void;
}) {
  const { t } = useI18n();
  const enumArray = Array.isArray(parameters.enum) ? parameters.enum : [];

  const containsUnparsableString = enumArray.some((val) => {
    return isNaN(val as number);
  });
  const containsString =
    containsUnparsableString ||
    enumArray.some((val) => typeof val === 'string');
  const [isNumber, setIsNumber] = React.useState(
    !!enumArray.length && !containsString,
  );
  return (
    <>
      <div className='fw-semibold small mb-1'>{t('formBuilder.possibleValues')}</div>
      <div
        style={{
          display:
            containsUnparsableString || !enumArray.length ? 'none' : 'block',
        }}
      >
        <FBCheckbox
          onChangeValue={() => {
            if (containsString || !isNumber) {
              // attempt converting enum values into numbers
              try {
                const newEnum = enumArray.map((val) => {
                  let newNum = 0;
                  if (val) newNum = parseFloat(val as string) || 0;
                  if (Number.isNaN(newNum))
                    throw new Error(`Could not convert ${val}`);
                  return newNum;
                });
                setIsNumber(true);
                onChange({
                  ...parameters,
                  enum: newEnum,
                });
              } catch (error) {
                console.error(error);
              }
            } else {
              // convert enum values back into strings
              const newEnum = enumArray.map((val) => `${val || 0}`);
              setIsNumber(false);
              onChange({
                ...parameters,
                enum: newEnum,
              });
            }
          }}
          isChecked={isNumber}
          disabled={containsUnparsableString}
          label={t('formBuilder.forceNumber')}
        />
      </div>
      <CardEnumOptions
        initialValues={enumArray}
        onChange={(newEnum: Array<string>) =>
          onChange({
            ...parameters,
            enum: newEnum,
          })
        }
        type={isNumber ? 'number' : 'string'}
      />
    </>
  );
}

/** Several answers from one list; the values are kept in the item schema. */
const CheckboxGroup: CardComponent = ({ parameters, onChange }) => {
  const { t } = useI18n();
  const items = (parameters.items ?? {}) as { enum?: string[] };

  return (
    <>
      <div className='fw-semibold small mb-1'>{t('formBuilder.possibleValues')}</div>
      <CardEnumOptions
        initialValues={Array.isArray(items.enum) ? items.enum : []}
        onChange={(values: string[]) =>
          onChange({
            ...parameters,
            items: { ...items, enum: values },
          } as CardComponentProps)
        }
        type='string'
      />
    </>
  );
};

const defaultInputs: { [key: string]: FormInput } = {
  dateTime: {
    displayName: 'Date-Time',
    matchIf: [
      {
        types: ['string'],
        format: 'date-time',
      },
    ],
    defaultDataSchema: {
      format: 'date-time',
    },
    defaultUiSchema: {},
    type: 'string',
    cardBody: getInputCardBodyComponent({ type: 'datetime-local' }),
    modalBody: CardDefaultParameterInputs,
  },
  date: {
    displayName: 'Date',
    matchIf: [
      {
        types: ['string'],
        format: 'date',
      },
    ],
    defaultDataSchema: {
      format: 'date',
    },
    defaultUiSchema: {},
    type: 'string',
    cardBody: getInputCardBodyComponent({ type: 'date' }),
    modalBody: CardDefaultParameterInputs,
  },
  time: {
    displayName: 'Time',
    matchIf: [
      {
        types: ['string'],
        format: 'time',
      },
    ],
    defaultDataSchema: {
      format: 'time',
    },
    defaultUiSchema: {},
    type: 'string',
    cardBody: getInputCardBodyComponent({ type: 'time' }),
    modalBody: CardDefaultParameterInputs,
  },
  checkbox: {
    displayName: 'Checkbox',
    matchIf: [
      {
        types: ['boolean'],
      },
    ],
    defaultDataSchema: {},
    defaultUiSchema: {},
    type: 'boolean',
    cardBody: Checkbox,
    modalBody: CardDefaultParameterInputs,
  },
  radio: {
    displayName: 'Radio',
    matchIf: [
      {
        types: ['string', 'number', 'integer', 'array', 'boolean', 'null'],
        widget: 'radio',
        enum: true,
      },
    ],
    defaultDataSchema: { enum: [] },
    defaultUiSchema: {
      'ui:widget': 'radio',
    },
    type: 'string',
    cardBody: MultipleChoice,
    modalBody: CardDefaultParameterInputs,
  },
  checkboxGroup: {
    displayName: 'Checkbox group',
    matchIf: [{ types: ['array'], widget: 'checkboxes' }],
    defaultDataSchema: {
      items: { type: 'string', enum: [] },
      uniqueItems: true,
    },
    defaultUiSchema: {
      'ui:widget': 'checkboxes',
    },
    type: 'array',
    cardBody: CheckboxGroup,
    modalBody: CardDefaultParameterInputs,
  },
  dropdown: {
    displayName: 'Dropdown',
    matchIf: [
      {
        types: ['string', 'number', 'integer', 'array', 'boolean', 'null'],
        enum: true,
      },
    ],
    defaultDataSchema: { enum: [] },
    defaultUiSchema: {},
    type: 'string',
    cardBody: MultipleChoice,
    modalBody: CardDefaultParameterInputs,
  },
};

export default defaultInputs;
