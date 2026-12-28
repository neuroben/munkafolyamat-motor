// Modified for Munkafolyamat-motor. Original: @ginkgo-bioworks/react-json-schema-form-builder 4.1.0,
// Copyright 2020-2026 Ginkgo Bioworks, Inc., Apache License 2.0 (see the LICENSE file of this package).
import { ReactElement, memo, useMemo } from 'react';
import FBRadioButton from './FBRadioButton';

type FBRadioGroupPropsType = {
  options: Array<{ label: string | ReactElement; value: string | number }>;
  onChange: (selection: string) => void;
  defaultValue?: any;
  horizontal?: boolean;
  required?: boolean;
  disabled?: boolean;
  autoFocus?: boolean;
  className?: string;
};

function FBRadioGroup(props: FBRadioGroupPropsType): ReactElement {
  const { options, defaultValue, onChange, horizontal, autoFocus, disabled } =
    props;

  // Use useMemo instead of creating new name on every render
  const name = useMemo(() => Math.random().toString(), []);

  return (
    <div
      role='radiogroup'
      className={`d-flex ${horizontal ? 'flex-row flex-wrap gap-3' : 'flex-column gap-2'}`}
    >
      <div>
        {options.map((option, index) => (
          <FBRadioButton
            value={option.value}
            label={option.label}
            name={name}
            key={option.value}
            checked={option.value === defaultValue}
            autoFocus={autoFocus && index === 1}
            onChange={onChange}
            disabled={disabled}
            horizontal={horizontal}
          />
        ))}
      </div>
    </div>
  );
}

export default memo(FBRadioGroup);
