// Modified for Munkafolyamat-motor. Original: @ginkgo-bioworks/react-json-schema-form-builder 4.1.0,
// Copyright 2020-2026 Ginkgo Bioworks, Inc., Apache License 2.0 (see the LICENSE file of this package).
﻿import {
  memo,
  ReactElement,
  useCallback,
  useEffect,
  useId,
  useMemo,
  useState,
  type ChangeEvent,
  type FocusEvent,
} from 'react';
import {
  categoryToNameMap,
  categoryType,
  defaultDataProps,
  defaultUiProps,
  getCardBody,
  subtractArray,
} from './utils';
import { getKeyForTitle } from './fieldKey';
import { getInputTypeLabel } from './inputTypeLabel';
import type { CardComponentProps, FormInput, ModLabels, Mods } from './types';
import Tooltip from './Tooltip';
import { useI18n } from '../../../../i18n/useI18n';
import AppSelect from '../../../../components/AppSelect';

function CardGeneralParameterInputs({
  parameters,
  onChange,
  allFormInputs,
  mods,
  showObjectNameInput = true,
}: {
  parameters: CardComponentProps;
  onChange: (newParams: CardComponentProps) => void;
  mods?: Mods;
  allFormInputs: { [key: string]: FormInput };
  showObjectNameInput?: boolean;
}): ReactElement {
  const { t } = useI18n();
  const id = useId();
  const [titleState, setTitleState] = useState(parameters.title);
  const [descriptionState, setDescriptionState] = useState(
    parameters.description,
  );

  useEffect(() => {
    setTitleState(parameters.title);
    setDescriptionState(parameters.description);
  }, [parameters.title, parameters.description]);

  const categoryMap = useMemo(
    () => categoryToNameMap(allFormInputs),
    [allFormInputs],
  );

  const fetchLabel = useCallback(
    (labelName: string, defaultLabel: string): string | undefined => {
      return mods?.labels?.[labelName as keyof ModLabels] ?? defaultLabel;
    },
    [mods?.labels],
  );

  const objectNameLabel = fetchLabel('objectNameLabel', t('formBuilder.keyPlaceholder'));
  const displayNameLabel = fetchLabel('displayNameLabel', t('templateBuilder.displayName'));
  const descriptionLabel = fetchLabel('descriptionLabel', t('common.description'));
  const inputTypeLabel = fetchLabel('inputTypeLabel', t('formBuilder.inputType'));

  const availableInputTypes = useMemo(() => {
    const definitionsInSchema =
      parameters.definitionData &&
      Object.keys(parameters.definitionData).length !== 0;

    let inputKeys = Object.keys(categoryMap).filter(
      (key) => key !== 'ref' || definitionsInSchema,
    );

    if (mods) {
      inputKeys = subtractArray(inputKeys, mods.deactivatedFormInputs);
    }

    return inputKeys
      .map((key) => ({
        value: key,
        label: getInputTypeLabel(t, key, allFormInputs),
      }))
      .sort((a, b) => a.label.localeCompare(b.label));
  }, [allFormInputs, categoryMap, mods, parameters.definitionData, t]);

  const selectedInputType = useMemo(() => {
    const selected = availableInputTypes.find(
      (option) => option.value === parameters.category,
    );

    if (selected) {
      return selected.value;
    }

    return availableInputTypes[0]?.value ?? '';
  }, [availableInputTypes, parameters.category]);

  const handleTitleChange = useCallback((event: ChangeEvent<HTMLInputElement>) => {
    setTitleState(event.target.value);
  }, []);

  const handleTitleBlur = useCallback(
    (event: FocusEvent<HTMLInputElement>) => {
      const title = event.target.value;
      if (title === (parameters.title ?? '')) return;

      onChange({
        ...parameters,
        title,
        // The item of a list has a fixed key.
        name: parameters.hideKey
          ? parameters.name
          : getKeyForTitle(title, parameters.name, parameters.neighborNames || [], mods),
      });
    },
    [mods, onChange, parameters],
  );

  const handleDescriptionChange = useCallback(
    (event: ChangeEvent<HTMLInputElement>) => {
      setDescriptionState(event.target.value);
    },
    [],
  );

  const handleDescriptionBlur = useCallback(
    (event: FocusEvent<HTMLInputElement>) => {
      if (event.target.value === (parameters.description ?? '')) return;
      onChange({ ...parameters, description: event.target.value });
    },
    [onChange, parameters],
  );

  const handleInputTypeChange = useCallback(
    (newCategory: string) => {
      if (!newCategory) {
        return;
      }

      const newProps = {
        ...defaultUiProps(newCategory, allFormInputs),
        ...defaultDataProps(newCategory, allFormInputs),
        name: parameters.name,
        // A group always has a value, so it cannot be required.
        required: newCategory === 'conditionalGroup' ? false : parameters.required,
      };

      if (newProps.$ref !== undefined && !newProps.$ref) {
        const firstDefinition = Object.keys(parameters.definitionData || {})[0];
        newProps.$ref = `#/definitions/${firstDefinition || 'empty'}`;
      }

      onChange({
        ...newProps,
        title: newProps.title || parameters.title,
        description: parameters.description,
        default: newProps.default || '',
        type: newProps.type || categoryType(newCategory, allFormInputs),
        category: newProps.category || newCategory,
      });
    },
    [allFormInputs, onChange, parameters],
  );

  const CardBody = useMemo(
    () => getCardBody(parameters.category || 'shortAnswer', allFormInputs),
    [parameters.category, allFormInputs],
  );

  return (
    <div className='d-flex flex-column gap-3'>
      <div className='row g-3'>
        <div className='col-12 col-md-7'>
          <label className='form-label' htmlFor={`${id}-title`}>
            {displayNameLabel}
          </label>
          <input
            id={`${id}-title`}
            value={titleState || ''}
            type='text'
            onChange={handleTitleChange}
            onBlur={handleTitleBlur}
            className='form-control'
            disabled={parameters.$ref !== undefined}
          />
          {showObjectNameInput && (
            <div className='form-builder__key'>
              {objectNameLabel}: <code>{parameters.name}</code>
              <Tooltip
                text={
                  mods?.tooltipDescriptions?.cardObjectName ??
                  t('formBuilder.cardObjectNameTooltip')
                }
              />
            </div>
          )}
        </div>

        <div className='col-12 col-md-5'>
          <label className='form-label' htmlFor={`${id}-type`}>
            {inputTypeLabel}
          </label>
          <AppSelect
            id={`${id}-type`}
            value={selectedInputType}
            onChange={handleInputTypeChange}
            options={availableInputTypes}
          />
        </div>
      </div>

      <div>
        <label className='form-label d-inline-flex align-items-center gap-1' htmlFor={`${id}-description`}>
          {descriptionLabel}
          <Tooltip
            text={
              mods?.tooltipDescriptions?.cardDescription ??
              t('formBuilder.cardDescriptionTooltip')
            }
          />
        </label>
        <input
          id={`${id}-description`}
          value={descriptionState || ''}
          type='text'
          onChange={handleDescriptionChange}
          onBlur={handleDescriptionBlur}
          className='form-control'
          disabled={parameters.$ref !== undefined}
        />
      </div>

      <div>
        <CardBody parameters={parameters} onChange={onChange} mods={mods || {}} />
      </div>
    </div>
  );
}

export default memo(CardGeneralParameterInputs);
