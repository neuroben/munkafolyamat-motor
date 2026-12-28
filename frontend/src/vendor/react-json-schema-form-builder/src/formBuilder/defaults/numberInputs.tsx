// Modified for Munkafolyamat-motor. Original: @ginkgo-bioworks/react-json-schema-form-builder 4.1.0,
// Copyright 2020-2026 Ginkgo Bioworks, Inc., Apache License 2.0 (see the LICENSE file of this package).
import FBCheckbox from '../FBCheckbox';
import Tooltip from '../Tooltip';
import type { FormInput, CardComponent } from '../types';
import { useI18n } from '../../../../../i18n/useI18n';

// specify the inputs required for a number type object
const CardNumberParameterInputs: CardComponent = ({ parameters, onChange }) => {
  const { t } = useI18n();

  return (
    <div className='d-flex flex-column gap-3'>
      <div>
        <label className='form-label fw-semibold small d-flex align-items-center gap-1'>
          <span>{t('formBuilder.multipleOf')}</span>
          <Tooltip
            text={t('formBuilder.multipleOfHelp')}
          />
        </label>
        <input
          className='form-control form-control-sm'
          value={parameters.multipleOf ? parameters.multipleOf : ''}
          placeholder='2'
          type='number'
          onChange={(ev) => {
            let newVal: null | number = parseFloat(ev.target.value);
            if (Number.isNaN(newVal)) newVal = null;
            onChange({
              ...parameters,
              multipleOf: newVal,
            });
          }}
        />
      </div>

      <div>
        <label className='form-label fw-semibold small'>{t('formBuilder.minimum')}</label>
        <input
          className='form-control form-control-sm'
          value={parameters.minimum || parameters.exclusiveMinimum || ''}
          placeholder='3'
          type='number'
          onChange={(ev) => {
            let newVal: null | number = parseFloat(ev.target.value);
            if (Number.isNaN(newVal)) newVal = null;
            // change either min or exclusiveMin depending on which one is active
            if (parameters.exclusiveMinimum) {
              onChange({
                ...parameters,
                exclusiveMinimum: newVal,
                minimum: null,
              });
            } else {
              onChange({
                ...parameters,
                minimum: newVal,
                exclusiveMinimum: null,
              });
            }
          }}
        />
      </div>

      <FBCheckbox
        onChangeValue={() => {
          const newMin = parameters.minimum || parameters.exclusiveMinimum;
          if (parameters.exclusiveMinimum) {
            onChange({
              ...parameters,
              exclusiveMinimum: null,
              minimum: newMin,
            });
          } else {
            onChange({
              ...parameters,
              exclusiveMinimum: newMin,
              minimum: null,
            });
          }
        }}
        isChecked={!!parameters.exclusiveMinimum}
        disabled={!parameters.minimum && !parameters.exclusiveMinimum}
        label={t('formBuilder.exclusiveMinimum')}
      />

      <div>
        <label className='form-label fw-semibold small'>{t('formBuilder.maximum')}</label>
        <input
          className='form-control form-control-sm'
          value={parameters.maximum || parameters.exclusiveMaximum || ''}
          placeholder='8'
          type='number'
          onChange={(ev) => {
            let newVal: null | number = parseFloat(ev.target.value);
            if (Number.isNaN(newVal)) newVal = null;
            // change either max or exclusiveMax depending on which one is active
            if (parameters.exclusiveMinimum) {
              onChange({
                ...parameters,
                exclusiveMaximum: newVal,
                maximum: null,
              });
            } else {
              onChange({
                ...parameters,
                maximum: newVal,
                exclusiveMaximum: null,
              });
            }
          }}
        />
      </div>

      <FBCheckbox
        onChangeValue={() => {
          const newMax = parameters.maximum || parameters.exclusiveMaximum;
          if (parameters.exclusiveMaximum) {
            onChange({
              ...parameters,
              exclusiveMaximum: null,
              maximum: newMax,
            });
          } else {
            onChange({
              ...parameters,
              exclusiveMaximum: newMax,
              maximum: null,
            });
          }
        }}
        isChecked={!!parameters.exclusiveMaximum}
        disabled={!parameters.maximum && !parameters.exclusiveMaximum}
        label={t('formBuilder.exclusiveMaximum')}
      />
    </div>
  );
};

const NumberField: CardComponent = ({ parameters, onChange }) => {
  const { t } = useI18n();

  return (
    <>
      <label className='form-label fw-semibold small'>{t('formBuilder.defaultNumber')}</label>
      <input
        className='form-control form-control-sm'
        value={
          parameters.default as string | number | readonly string[] | undefined
        }
        placeholder={t('formBuilder.defaultPlaceholder')}
        type='number'
        onChange={(ev) =>
          onChange({
            ...parameters,
            default: parseFloat(ev.target.value),
          })
        }
      />
    </>
  );
};

const numberInputs: { [key: string]: FormInput } = {
  integer: {
    displayName: 'Integer',
    matchIf: [
      {
        types: ['integer'],
      },
      {
        types: ['integer'],
        widget: 'number',
      },
    ],
    defaultDataSchema: {},
    defaultUiSchema: {},
    type: 'integer',
    cardBody: NumberField,
    modalBody: CardNumberParameterInputs,
  },
  number: {
    displayName: 'Number',
    matchIf: [
      {
        types: ['number'],
      },
    ],
    defaultDataSchema: {},
    defaultUiSchema: {},
    type: 'number',
    cardBody: NumberField,
    modalBody: CardNumberParameterInputs,
  },
};

export default numberInputs;
