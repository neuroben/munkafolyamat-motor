// Modified for Munkafolyamat-motor. Original: @ginkgo-bioworks/react-json-schema-form-builder 4.1.0,
// Copyright 2020-2026 Ginkgo Bioworks, Inc., Apache License 2.0 (see the LICENSE file of this package).
import FBCheckbox from '../FBCheckbox';
import Tooltip from '../Tooltip';
import type { FormInput, CardComponent } from '../types';
import { PlaceholderInput } from '../PlaceholderInput';
import { useI18n } from '../../../../../i18n/useI18n';

// specify the inputs required for a string type object
const CardLongAnswerParameterInputs: CardComponent = ({
  parameters,
  onChange,
}) => {
  const { t } = useI18n();
  return (
    <div className='d-flex flex-column gap-3'>
      <div>
        <label className='form-label fw-semibold small'>{t('validation.minLength')}</label>
        <input
          className='form-control form-control-sm'
          value={parameters.minLength ? parameters.minLength : ''}
          placeholder={t('validation.minLength')}
          type='number'
          onChange={(ev) => {
            onChange({
              ...parameters,
              minLength: parseInt(ev.target.value, 10),
            });
          }}
        />
      </div>

      <div>
        <label className='form-label fw-semibold small'>{t('validation.maxLength')}</label>
        <input
          className='form-control form-control-sm'
          value={parameters.maxLength ? parameters.maxLength : ''}
          placeholder={t('validation.maxLength')}
          type='number'
          onChange={(ev) => {
            onChange({
              ...parameters,
              maxLength: parseInt(ev.target.value, 10),
            });
          }}
        />
      </div>

      <div>
        <label className='form-label fw-semibold small d-flex align-items-center gap-1'>
          <span>{t('formBuilder.regularExpressionPattern')}</span>
          <a
            href='https://developer.mozilla.org/en-US/docs/Web/JavaScript/Guide/Regular_Expressions'
            target='_blank'
            rel='noopener noreferrer'
          >
            <Tooltip
              inLink
              text={t('formBuilder.regularExpressionPatternHelp')}
            />
          </a>
        </label>
        <input
          className='form-control form-control-sm'
          value={parameters.pattern ? parameters.pattern : ''}
          placeholder={t('formBuilder.regularExpressionPattern')}
          type='text'
          onChange={(ev) => {
            onChange({
              ...parameters,
              pattern: ev.target.value,
            });
          }}
        />
      </div>

      <PlaceholderInput parameters={parameters} onChange={onChange} />

      <div className='mt-2'>
        <FBCheckbox
          onChangeValue={() => {
            onChange({
              ...parameters,
              'ui:autofocus': parameters['ui:autofocus']
                ? parameters['ui:autofocus'] !== true
                : true,
            });
          }}
          isChecked={
            parameters['ui:autofocus']
              ? parameters['ui:autofocus'] === true
              : false
          }
          label={t('formBuilder.autoFocus')}
        />
      </div>
    </div>
  );
};

const LongAnswer: CardComponent = ({ parameters, onChange }) => {
  const { t } = useI18n();
  return (
    <>
      <label className='form-label fw-semibold small'>{t('formBuilder.defaultValue')}</label>
      <textarea
        className='form-control form-control-sm'
        value={
          parameters.default as string | number | readonly string[] | undefined
        }
        placeholder={t('formBuilder.defaultPlaceholder')}
        rows={3}
        onChange={(ev) => onChange({ ...parameters, default: ev.target.value })}
      />
    </>
  );
};

const longAnswerInput: { [key: string]: FormInput } = {
  longAnswer: {
    displayName: 'Long Answer',
    matchIf: [
      {
        types: ['string'],
        widget: 'textarea',
      },
    ],
    defaultDataSchema: {},
    defaultUiSchema: {
      'ui:widget': 'textarea',
    },
    type: 'string',
    cardBody: LongAnswer,
    modalBody: CardLongAnswerParameterInputs as CardComponent,
  },
};

export default longAnswerInput;
