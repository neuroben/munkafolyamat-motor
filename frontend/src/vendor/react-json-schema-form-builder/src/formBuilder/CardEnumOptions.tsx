// Modified for Munkafolyamat-motor. Original: @ginkgo-bioworks/react-json-schema-form-builder 4.1.0,
// Copyright 2020-2026 Ginkgo Bioworks, Inc., Apache License 2.0 (see the LICENSE file of this package).
import React, {
  ReactElement,
  useState,
  useRef,
  useEffect,
  useCallback,
  memo,
} from 'react';
import { useI18n } from '../../../../i18n/useI18n';

interface CardEnumOptionsProps {
  initialValues: Array<any>;
  onChange: (newEnums: Array<any>) => void;
  type: string;
}

// Input field corresponding to an array of values, add and remove
function CardEnumOptions({
  initialValues,
  onChange,
  type,
}: CardEnumOptionsProps): ReactElement {
  const { t } = useI18n();
  // Use ref for stable ID generation (avoids issues with module-level counter)
  const nextIdRef = useRef(0);
  const generateId = useCallback(() => {
    nextIdRef.current += 1;
    return `enum-${nextIdRef.current}`;
  }, []);

  // Track stable IDs for each value to prevent focus loss on re-render
  const [itemIds, setItemIds] = useState<string[]>(() =>
    initialValues.map(() => {
      nextIdRef.current += 1;
      return `enum-${nextIdRef.current}`;
    }),
  );

  // Keep itemIds in sync with initialValues length
  // Only handle additions here - removals are handled explicitly in handleRemove
  const prevLengthRef = useRef(initialValues.length);
  useEffect(() => {
    const currentLength = initialValues.length;
    const prevLength = prevLengthRef.current;

    if (currentLength > prevLength) {
      // Items were added externally - add new IDs
      setItemIds((prevIds) => {
        const newIds = [...prevIds];
        for (let i = prevLength; i < currentLength; i++) {
          newIds.push(generateId());
        }
        return newIds;
      });
    }

    prevLengthRef.current = currentLength;
  }, [initialValues.length, generateId]);

  const handleRemove = (indexToRemove: number) => {
    // Update IDs first to remove the correct one
    setItemIds((ids) => [
      ...ids.slice(0, indexToRemove),
      ...ids.slice(indexToRemove + 1),
    ]);
    // Then update values
    onChange(
      [
        ...initialValues.slice(0, indexToRemove),
        ...initialValues.slice(indexToRemove + 1),
      ],
    );
  };

  const possibleValues = initialValues.map((value, index) => {
    const itemId = itemIds[index] || `fallback-${index}`;

    return (
      <div
        key={itemId}
        className='d-flex flex-row align-items-center gap-2 mb-2 w-100'
      >
        <input
          className='form-control form-control-sm'
          value={value === undefined || value === null ? '' : value}
          placeholder={t('formBuilder.possibleValuePlaceholder')}
          type={type === 'string' ? 'text' : 'number'}
          onChange={(ev: React.ChangeEvent<HTMLInputElement>) => {
            let newVal: string | number;
            switch (type) {
              case 'string':
                newVal = ev.target.value;
                break;
              case 'number':
              case 'integer':
                newVal = parseFloat(ev.target.value);
                if (Number.isInteger(newVal))
                  newVal = parseInt(ev.target.value, 10);
                if (Number.isNaN(newVal)) newVal = 0;
                break;
              default:
                throw new Error(`Enum called with unknown type ${type}`);
            }
            onChange(
              [
                ...initialValues.slice(0, index),
                newVal,
                ...initialValues.slice(index + 1),
              ],
            );
          }}
        />
        <button
          type='button'
          className='btn btn-sm btn-outline-danger'
          onClick={() => handleRemove(index)}
          aria-label={t('formBuilder.removePossibleValueAria')}
        >
          x
        </button>
      </div>
    );
  });

  const handleAdd = useCallback(() => {
    // add a new dropdown option
    onChange(
      [...initialValues, type === 'string' ? '' : 0],
    );
  }, [initialValues, onChange, type]);

  return (
    <>
      {possibleValues}
      <button
        type='button'
        className='btn btn-sm btn-outline-primary'
        aria-label={t('formBuilder.addPossibleValueAria')}
        onClick={handleAdd}
      >
        {t('formBuilder.addValue')}
      </button>
    </>
  );
}

export default memo(CardEnumOptions);
