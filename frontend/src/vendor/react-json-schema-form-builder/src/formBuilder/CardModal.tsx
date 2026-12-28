// Modified for Munkafolyamat-motor. Original: @ginkgo-bioworks/react-json-schema-form-builder 4.1.0,
// Copyright 2020-2026 Ginkgo Bioworks, Inc., Apache License 2.0 (see the LICENSE file of this package).
import React, { useState, useEffect, useCallback, memo } from 'react';
import { createPortal } from 'react-dom';
import ActionDialog from '../../../../components/ActionDialog';
import DependencyField from './dependencies/DependencyField';
import type { CardModal, CardComponentProps } from './types';
import Tooltip from './Tooltip';
import { useI18n } from '../../../../i18n/useI18n';

const CardModalComponent: CardModal = ({
  componentProps,
  onChange,
  isOpen,
  onClose,
  TypeSpecificParameters,
}) => {
  const { t } = useI18n();
  // assign state values for parameters that should only change on hitting "Save"
  const [componentPropsState, setComponentProps] = useState(componentProps);

  useEffect(() => {
    if (isOpen) {
      setComponentProps(componentProps);
    }
  }, [isOpen, componentProps]);

  const handleTypeSpecificChange = useCallback(
    (newState: CardComponentProps) => {
      setComponentProps((prev) => ({
        ...prev,
        ...newState,
      }));
    },
    [],
  );

  const handleColumnSizeChange = useCallback(
    (ev: React.ChangeEvent<HTMLInputElement>) => {
      setComponentProps((prev) => ({
        ...prev,
        'ui:column': ev.target.value,
      }));
    },
    [],
  );

  const handleDependencyChange = useCallback(
    (newState: Partial<CardComponentProps>) => {
      setComponentProps((prev) => ({
        ...prev,
        ...newState,
      }));
    },
    [],
  );

  const handleCancel = useCallback(() => {
    onClose();
    setComponentProps(componentProps);
  }, [onClose, componentProps]);

  const handleSave = useCallback(() => {
    onClose();
    onChange(componentPropsState);
  }, [onClose, onChange, componentPropsState]);

  if (!isOpen) {
    return null;
  }

  // Rendered at the end of the body: inside the list the item would clip it.
  return createPortal(
    <ActionDialog
      title={`${t('formBuilder.additionalSettings')}: ${componentProps.title || componentProps.name}`}
      confirmLabel={t('formBuilder.done')}
      isWide
      onClose={handleCancel}
      onConfirm={handleSave}
    >
      <div className='d-flex flex-column gap-3' data-testid='card-modal'>
                <TypeSpecificParameters
                  parameters={componentPropsState}
                  onChange={handleTypeSpecificChange}
                />

                <label className='form-label fw-semibold d-flex align-items-center gap-1 mb-1'>
                  <span>{t('formBuilder.columnSize')}</span>
                  <a
                    href='https://developer.mozilla.org/en-US/docs/Web/CSS/CSS_Grid_Layout/Basic_Concepts_of_Grid_Layout'
                    target='_blank'
                    rel='noopener noreferrer'
                  >
                    <Tooltip inLink text={t('formBuilder.columnSize')} />
                  </a>
                </label>
                <input
                  className='form-control form-control-sm'
                  value={componentPropsState['ui:column'] || ''}
                  placeholder={t('formBuilder.columnSizePlaceholder')}
                  type='number'
                  min={0}
                  onChange={handleColumnSizeChange}
                />

                {/* Permission rules and the server do not know dependent fields.
                    The conditional group replaces them, so a dependency can
                    only be removed here. */}
                {componentProps.dependents && componentProps.dependents.length > 0 && (
                  <DependencyField
                    parameters={componentPropsState}
                    onChange={handleDependencyChange}
                  />
                )}
      </div>
    </ActionDialog>,
    document.body,
  );
};

export default memo(CardModalComponent);
