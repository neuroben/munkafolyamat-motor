// Modified for Munkafolyamat-motor. Original: @ginkgo-bioworks/react-json-schema-form-builder 4.1.0,
// Copyright 2020-2026 Ginkgo Bioworks, Inc., Apache License 2.0 (see the LICENSE file of this package).
import type { FormInput, CardComponent } from '../types';
import { PlaceholderInput } from '../PlaceholderInput';
import { useI18n } from '../../../../../i18n/useI18n';
import AppSelect from '../../../../../components/AppSelect';

export const CardReferenceParameterInputs: CardComponent = ({
  parameters,
  onChange,
}) => {
  return <PlaceholderInput parameters={parameters} onChange={onChange} />;
};

const RefChoice: CardComponent = ({ parameters, onChange }) => {
  const { t } = useI18n();
  const pathArr = (parameters.$ref || '').split('/');
  const defData = (parameters.definitionData || {}) as Record<
    string,
    { title?: string }
  >;
  const currentValueLabel =
    pathArr.length === 3 &&
    pathArr[0] === '#' &&
    pathArr[1] === 'definitions' &&
    defData[pathArr[2]]
      ? defData[pathArr[2]].title || parameters.$ref
      : parameters.$ref;

  const options = Object.keys(defData).map((key) => ({
    value: `#/definitions/${key}`,
    label: defData[key].title || `#/definitions/${key}`,
  }));

  return (
    <AppSelect
      size='sm'
      value={parameters.$ref || ''}
      placeholder={currentValueLabel || t('formBuilder.reference')}
      onChange={(nextValue) => {
        onChange({ ...parameters, $ref: nextValue });
      }}
      options={[
        ...(parameters.$ref ? [] : [{ value: '', label: currentValueLabel || t('formBuilder.reference') }]),
        ...options,
      ]}
    />
  );
};

const referenceInputs: { [key: string]: FormInput } = {
  ref: {
    displayName: 'Reference',
    matchIf: [
      {
        types: ['null'],
        $ref: true,
      },
    ],
    defaultDataSchema: {
      $ref: '',
      title: '',
      description: '',
    },
    defaultUiSchema: {},
    type: 'string',
    cardBody: RefChoice,
    modalBody: CardReferenceParameterInputs,
  },
};

export default referenceInputs;
