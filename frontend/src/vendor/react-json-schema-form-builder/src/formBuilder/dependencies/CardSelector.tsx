// Modified for Munkafolyamat-motor. Original: @ginkgo-bioworks/react-json-schema-form-builder 4.1.0,
// Copyright 2020-2026 Ginkgo Bioworks, Inc., Apache License 2.0 (see the LICENSE file of this package).
import { useState, ReactElement } from 'react';
import { getRandomId } from '../utils';
import { useI18n } from '../../../../../i18n/useI18n';
import AppSelect from '../../../../../components/AppSelect';

// a field that lets you choose adjacent blocks
export default function CardSelector({
  possibleChoices,
  chosenChoices,
  onChange,
  placeholder,
}: {
  possibleChoices: Array<string>;
  chosenChoices: Array<string>;
  onChange: (chosenChoices: Array<string>) => void;
  placeholder: string;
}): ReactElement {
  const { t } = useI18n();
  const [elementId] = useState(getRandomId());
  const availableChoices = possibleChoices.filter(
    (choice) => !chosenChoices.includes(choice),
  );

  const handleSelectionChange = (selected: string) => {
    if (!selected) {
      return;
    }

    onChange([...chosenChoices, selected]);
  };

  return (
    <>
      <ul className='list-unstyled mb-2'>
        {chosenChoices.map((chosenChoice, index) => (
          <li
            key={`${elementId}_neighbor_${index}`}
            className='d-flex align-items-center gap-2 mb-1'
          >
            <span>{chosenChoice}</span>
            <button
              type='button'
              className='btn btn-sm btn-link text-danger p-0 text-decoration-none'
              aria-label={t('formBuilder.removePossibleValueAria')}
              onClick={() =>
                onChange([
                  ...chosenChoices.slice(0, index),
                  ...chosenChoices.slice(index + 1),
                ])
              }
            >
              x
            </button>
          </li>
        ))}
      </ul>
      <AppSelect
        size='sm'
        value=''
        placeholder={placeholder}
        onChange={handleSelectionChange}
        options={[
          { value: '', label: placeholder },
          ...availableChoices.map((choice) => ({
            value: choice,
            label: choice,
          })),
        ]}
      />
    </>
  );
}
