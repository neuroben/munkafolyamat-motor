// Modified for Munkafolyamat-motor. Original: @ginkgo-bioworks/react-json-schema-form-builder 4.1.0,
// Copyright 2020-2026 Ginkgo Bioworks, Inc., Apache License 2.0 (see the LICENSE file of this package).
import type { CardComponent } from './types';
import Tooltip from './Tooltip';
import { useI18n } from '../../../../i18n/useI18n';

export const PlaceholderInput: CardComponent = ({ parameters, onChange }) => {
  const { t } = useI18n();

  return (
    <>
      <label className='form-label fw-semibold d-flex align-items-center gap-1'>
        <span>{t('formBuilder.placeholder')}</span>
        <a
          href='https://developer.mozilla.org/en-US/docs/Web/HTML/Element/input#attr-placeholder'
          target='_blank'
          rel='noopener noreferrer'
        >
          <Tooltip
            inLink
            text={t('formBuilder.placeholderHelp')}
          />
        </a>
      </label>
      <input
        className='form-control form-control-sm'
        value={parameters['ui:placeholder'] ? parameters['ui:placeholder'] : ''}
        placeholder={t('formBuilder.placeholder')}
        type='text'
        onChange={(ev) => {
          onChange({
            ...parameters,
            'ui:placeholder': ev.target.value,
          });
        }}
      />
    </>
  );
};
