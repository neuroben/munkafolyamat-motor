// Modified for Munkafolyamat-motor. Original: @ginkgo-bioworks/react-json-schema-form-builder 4.1.0,
// Copyright 2020-2026 Ginkgo Bioworks, Inc., Apache License 2.0 (see the LICENSE file of this package).
import { FC, memo, useId } from 'react';

interface FBCheckboxProps {
  onChangeValue: () => void;
  isChecked: boolean;
  label?: string;
  value?: string;
  disabled?: boolean;
  dataTest?: string;
}

const FBCheckbox: FC<FBCheckboxProps> = ({
  onChangeValue,
  value = '',
  isChecked = false,
  label = '',
  disabled = false,
  dataTest = '',
}) => {
  const inputId = useId();

  return (
    <div
      data-testid='checkbox'
      className='form-check d-flex align-items-center gap-2 m-0'
    >
      <input
        id={inputId}
        className='form-check-input mt-0'
        data-testid={dataTest || undefined}
        onChange={() => {
          if (!disabled) {
            onChangeValue();
          }
        }}
        value={value}
        disabled={disabled}
        checked={isChecked}
        type='checkbox'
      />
      {label && (
        <label className='form-check-label small' htmlFor={inputId}>
          {label}
        </label>
      )}
    </div>
  );
};

export default memo(FBCheckbox);
