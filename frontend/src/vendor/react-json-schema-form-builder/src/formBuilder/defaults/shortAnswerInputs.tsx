// Modified for Munkafolyamat-motor. Original: @ginkgo-bioworks/react-json-schema-form-builder 4.1.0,
// Copyright 2020-2026 Ginkgo Bioworks, Inc., Apache License 2.0 (see the LICENSE file of this package).
import FBCheckbox from '../FBCheckbox';
import Tooltip from '../Tooltip';
import type { CardComponent, FormInput, DataType } from '../types';
import { PlaceholderInput } from '../PlaceholderInput';
import { useI18n } from '../../../../../i18n/useI18n';
import AppSelect from '../../../../../components/AppSelect';

type FormatDictionaryKey = '' | 'email' | 'hostname' | 'uri' | 'regex';

const formatTypeDictionary = {
  email: 'email',
  url: 'uri',
};

type FormatTypeDictionaryKey = 'email' | 'url';

type AutoDictionaryKey =
  | ''
  | 'email'
  | 'username'
  | 'password'
  | 'street-address'
  | 'country';

// specify the inputs required for a string type object
const CardShortAnswerParameterInputs: CardComponent = ({
  parameters,
  onChange,
}) => {
  const { t } = useI18n();
  const formatDictionary = {
    '': t('formBuilder.none'),
    email: t('formBuilder.email'),
    hostname: t('formBuilder.hostname'),
    uri: t('formBuilder.uri'),
    regex: t('formBuilder.regularExpression'),
  };
  const autoDictionary = {
    '': t('formBuilder.none'),
    email: t('formBuilder.email'),
    username: t('formBuilder.userName'),
    password: t('formBuilder.inputTypePassword'),
    'street-address': t('formBuilder.streetAddress'),
    country: t('formBuilder.country'),
  };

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

      <div>
        <label className='form-label fw-semibold small d-flex align-items-center gap-1'>
          <span>{t('formBuilder.format')}</span>
          <Tooltip
            text={t('formBuilder.formatHelp')}
          />
        </label>
        <AppSelect
          size='sm'
          value={typeof parameters.format === 'string' ? parameters.format : ''}
          onChange={(nextValue) => {
            onChange({
              ...parameters,
              format: nextValue,
            });
          }}
          options={Object.keys(formatDictionary).map((key) => ({
            value: key,
            label: formatDictionary[key as FormatDictionaryKey],
          }))}
        />
      </div>

      <div>
        <label className='form-label fw-semibold small d-flex align-items-center gap-1'>
          <span>{t('formBuilder.autoCompleteCategory')}</span>
          <a
            href='https://developer.mozilla.org/en-US/docs/Web/HTML/Attributes/autocomplete'
            target='_blank'
            rel='noopener noreferrer'
          >
            <Tooltip
              inLink
              text={t('formBuilder.autoCompleteCategoryHelp')}
            />
          </a>
        </label>
        <AppSelect
          size='sm'
          value={
            typeof parameters['ui:autocomplete'] === 'string'
              ? parameters['ui:autocomplete']
              : ''
          }
          onChange={(nextValue) => {
            onChange({
              ...parameters,
              'ui:autocomplete': nextValue,
            });
          }}
          options={Object.keys(autoDictionary).map((key) => ({
            value: key,
            label: autoDictionary[key as AutoDictionaryKey],
          }))}
        />
      </div>

      <PlaceholderInput parameters={parameters} onChange={onChange} />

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
  );
};

const ShortAnswerField: CardComponent = ({ parameters, onChange }) => {
  const { t } = useI18n();
  return (
    <>
      <label className='form-label fw-semibold small'>{t('formBuilder.defaultValue')}</label>
      <input
        className='form-control form-control-sm'
        value={
          parameters.default as string | number | readonly string[] | undefined
        }
        placeholder={t('formBuilder.defaultPlaceholder')}
        type={
          (formatTypeDictionary[
            parameters.format as FormatTypeDictionaryKey
          ] as 'email' | 'url') || 'text'
        }
        onChange={(ev) => onChange({ ...parameters, default: ev.target.value })}
      />
    </>
  );
};

const Password: CardComponent = ({ parameters, onChange }) => {
  const { t } = useI18n();
  return (
    <>
      <label className='form-label fw-semibold small'>{t('formBuilder.defaultValue')}</label>
      <input
        className='form-control form-control-sm'
        value={
          parameters.default as string | number | readonly string[] | undefined
        }
        placeholder={t('formBuilder.defaultPlaceholder')}
        type='password'
        onChange={(ev) => onChange({ ...parameters, default: ev.target.value })}
      />
    </>
  );
};

const shortAnswerInput: { [key: string]: FormInput } = {
  shortAnswer: {
    displayName: 'Short Answer',
    matchIf: [
      {
        types: ['string'],
      },
      ...['email', 'hostname', 'uri', 'regex'].map((format) => ({
        types: ['string'] as DataType[],
        format,
      })),
    ],
    defaultDataSchema: {},
    defaultUiSchema: {},
    type: 'string',
    cardBody: ShortAnswerField,
    modalBody: CardShortAnswerParameterInputs,
  },
  password: {
    displayName: 'Password',
    matchIf: [
      {
        types: ['string'],
        widget: 'password',
      },
    ],
    defaultDataSchema: {},
    defaultUiSchema: {
      'ui:widget': 'password',
    },
    type: 'string',
    cardBody: Password,
    modalBody: CardShortAnswerParameterInputs,
  },
};

export default shortAnswerInput;
