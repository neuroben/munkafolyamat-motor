// Modified for Munkafolyamat-motor. Original: @ginkgo-bioworks/react-json-schema-form-builder 4.1.0,
// Copyright 2020-2026 Ginkgo Bioworks, Inc., Apache License 2.0 (see the LICENSE file of this package).
import { useState, ReactElement } from 'react';
import CardEnumOptions from '../CardEnumOptions';
import CardSelector from './CardSelector';
import FBCheckbox from '../FBCheckbox';
import { getRandomId } from '../utils';
import { useI18n } from '../../../../../i18n/useI18n';

type CombinationValue = string | number | any[] | { [key: string]: any };

// handle value options for different card types
export default function ValueSelector({
  possibility,
  onChange,
  parentEnums,
  parentType,
  parentName,
  parentSchema,
}: {
  possibility: {
    children: Array<string>;
    value?: any;
  };
  onChange: (newPossibility: { children: Array<string>; value?: any }) => void;
  parentEnums?: Array<string | number>;
  parentType?: string;
  parentName?: string;
  parentSchema?: any;
}): ReactElement {
  const { t } = useI18n();
  const [elementId] = useState(getRandomId());

  if (possibility.value) {
    // enum type
    if (parentEnums) {
      const enumType = typeof parentEnums[0] === 'number' ? 'number' : 'string';
      if (enumType === 'string')
        return (
          <CardSelector
            possibleChoices={parentEnums.map((val) => `${val}`)}
            chosenChoices={possibility.value.enum}
            onChange={(chosenChoices: Array<string>) =>
              onChange({ ...possibility, value: { enum: chosenChoices } })
            }
            placeholder={t('formBuilder.possibleValuePlaceholder')}
          />
        );
      if (enumType === 'number')
        return (
          <CardSelector
            possibleChoices={parentEnums.map((val) => `${val}`)}
            chosenChoices={possibility.value.enum}
            onChange={(chosenChoices: Array<string>) =>
              onChange({
                ...possibility,
                value: {
                  enum: chosenChoices.map((val) => Number.parseFloat(val)),
                },
              })
            }
            placeholder={t('formBuilder.possibleValuePlaceholder')}
          />
        );
    }

    // check box type
    if (parentType === 'boolean') {
      return (
        <FBCheckbox
          onChangeValue={() => {
            if (possibility.value.enum && possibility.value.enum[0]) {
              onChange({
                ...possibility,
                value: { enum: [false] },
              });
            } else {
              onChange({
                ...possibility,
                value: { enum: [true] },
              });
            }
          }}
          isChecked={possibility.value.enum && possibility.value.enum[0]}
          label={parentName}
        />
      );
    }

    // object type
    if (parentType === 'object') {
      const enumArr: Array<{
        [key: string]: CombinationValue;
      }> = possibility.value.enum;

      const getInput = (val: CombinationValue, index: number, key: string) => {
        switch (typeof val) {
          case 'string':
            return (
              <input
                className='form-control form-control-sm'
                value={val || ''}
                placeholder={t('formBuilder.stringValuePlaceholder')}
                type='text'
                onChange={(ev) => {
                  const newVal = ev.target.value;
                  const oldCombo = possibility.value.enum[index];
                  onChange({
                    ...possibility,
                    value: {
                      enum: [
                        ...enumArr.slice(0, index),
                        { ...oldCombo, [key]: newVal },
                        ...enumArr.slice(index + 1),
                      ],
                    },
                  });
                }}
              />
            );
          case 'number':
            return (
              <input
                className='form-control form-control-sm'
                value={val || ''}
                placeholder={t('formBuilder.numberValuePlaceholder')}
                type='number'
                onChange={(ev) => {
                  const newVal = Number.parseFloat(ev.target.value);
                  const oldCombo = possibility.value.enum[index];
                  onChange({
                    ...possibility,
                    value: {
                      enum: [
                        ...enumArr.slice(0, index),
                        { ...oldCombo, [key]: newVal },
                        ...enumArr.slice(index + 1),
                      ],
                    },
                  });
                }}
              />
            );
          case 'object':
            return (
              <textarea
                className='form-control form-control-sm'
                value={JSON.stringify(val) || ''}
                placeholder={t('formBuilder.objectJsonPlaceholder')}
                rows={3}
                onChange={(ev) => {
                  let newVal = val;
                  try {
                    newVal = JSON.parse(ev.target.value);
                  } catch {
                    console.error('invalid JSON object input');
                  }
                  const oldCombo = possibility.value.enum[index];
                  onChange({
                    ...possibility,
                    value: {
                      enum: [
                        ...enumArr.slice(0, index),
                        { ...oldCombo, [key]: newVal },
                        ...enumArr.slice(index + 1),
                      ],
                    },
                  });
                }}
              />
            );
          default:
            return (
              <input
                className='form-control form-control-sm'
                value={`${val}`}
                type='text'
                readOnly
              />
            );
        }
      };

      return (
        <div>
          <ul className='list-unstyled d-flex flex-column gap-2 mb-2'>
            {enumArr.map((combination, index) => (
              <li key={`${elementId}_possibleValue${index}`} className='border rounded p-2'>
                {Object.keys(combination).map((key) => {
                  const val: CombinationValue = combination[key];
                  return (
                    <div key={key} className='mb-2'>
                      <div className='fw-semibold small mb-1'>{key}:</div>
                      {getInput(val, index, key)}
                    </div>
                  );
                })}
                <button
                  type='button'
                  className='btn btn-sm btn-outline-danger'
                  onClick={() =>
                    onChange({
                      ...possibility,
                      value: {
                        enum: [
                          ...enumArr.slice(0, index),
                          ...enumArr.slice(index + 1),
                        ],
                      },
                    })
                  }
                >
                  {t('formBuilder.delete')}
                </button>
              </li>
            ))}
          </ul>
          <button
            type='button'
            className='btn btn-sm btn-outline-primary'
            onClick={() => {
              const newCase: { [key: string]: any } = {};
              const propArr: { [key: string]: any } = parentSchema
                ? parentSchema.properties
                : {};
              Object.keys(propArr).forEach((key) => {
                if (
                  propArr[key].type === 'number' ||
                  propArr[key].type === 'integer'
                ) {
                  newCase[key] = 0;
                } else if (propArr[key].type === 'array' || propArr[key].enum) {
                  newCase[key] = [];
                } else if (
                  propArr[key].type === 'object' ||
                  propArr[key].properties
                ) {
                  newCase[key] = {};
                } else {
                  newCase[key] = '';
                }
              });
              onChange({
                ...possibility,
                value: { enum: [...enumArr, newCase] },
              });
            }}
          >
            {t('formBuilder.addCase')}
          </button>
        </div>
      );
    }

    return (
      <CardEnumOptions
        initialValues={possibility.value.enum}
        onChange={(newEnum: Array<any>) =>
          onChange({ ...possibility, value: { enum: newEnum } })
        }
        type={parentType || 'string'}
      />
    );
  }

  return <div className='text-muted small'>{t('formBuilder.appearIfDefined')}</div>;
}
