// Modified for Munkafolyamat-motor. Original: @ginkgo-bioworks/react-json-schema-form-builder 4.1.0,
// Copyright 2020-2026 Ginkgo Bioworks, Inc., Apache License 2.0 (see the LICENSE file of this package).
import { ReactElement, memo, useCallback, useMemo } from 'react';

type Props = {
  label: ReactElement | string;
  value?: any;
  name?: string;
  checked?: boolean;
  required?: boolean;
  disabled?: boolean;
  autoFocus?: boolean;
  horizontal?: boolean;
  onChange: (selection: string) => void;
};

function FBRadioButton(props: Props): ReactElement {
  const {
    label,
    value,
    checked,
    name,
    onChange,
    required,
    disabled,
    autoFocus,
    horizontal,
  } = props;

  const handleChange = useCallback(() => {
    onChange(value);
  }, [onChange, value]);

  const inputId = useMemo(
    () => `${name || 'fb-radio'}-${String(value)}-${Math.random().toString(36).slice(2)}`,
    [name, value],
  );

  return (
    <div className={`form-check ${horizontal ? 'form-check-inline' : ''}`}>
      <input
        id={inputId}
        className='form-check-input'
        type='radio'
        name={name}
        checked={checked}
        required={required}
        disabled={disabled}
        autoFocus={autoFocus}
        onChange={handleChange}
      />
      <label className='form-check-label small' htmlFor={inputId}>
        {label}
      </label>
    </div>
  );
}

export default memo(FBRadioButton);
