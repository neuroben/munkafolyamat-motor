// Modified for Munkafolyamat-motor. Original: @ginkgo-bioworks/react-json-schema-form-builder 4.1.0,
// Copyright 2020-2026 Ginkgo Bioworks, Inc., Apache License 2.0 (see the LICENSE file of this package).
import { useState, ReactElement } from 'react';
import FBRadioGroup from '../radio/FBRadioGroup';
import TooltipComponent from '../Tooltip';
import DependencyWarning from './DependencyWarning';
import DependencyPossibility from './DependencyPossibility';
import { getRandomId } from '../utils';
import { useI18n } from '../../../../../i18n/useI18n';

// checks whether an array corresponds to oneOf dependencies
function checkIfValueBasedDependency(
  dependents: Array<{
    children: Array<string>;
    value?: any;
  }>,
) {
  let valueBased = true;
  if (dependents && Array.isArray(dependents) && dependents.length > 0) {
    dependents.forEach((possibility) => {
      if (!possibility.value || !possibility.value.enum) {
        valueBased = false;
      }
    });
  } else {
    valueBased = false;
  }

  return valueBased;
}

type DependencyParams = {
  [key: string]: any;
  name?: string;
  dependents?: Array<{
    children: Array<string>;
    value?: any;
  }>;
  type?: string;
  enum?: Array<string | number>;
  neighborNames?: Array<string>;
  schema?: any;
};

export default function DependencyField({
  parameters,
  onChange,
}: {
  parameters: DependencyParams;
  onChange: (newParams: DependencyParams) => void;
}): ReactElement {
  const { t } = useI18n();
  const [elementId] = useState(getRandomId());
  const valueBased = checkIfValueBasedDependency(parameters.dependents || []);

  return (
    <div>
      <div className='fw-semibold small d-flex align-items-center gap-1 mb-2'>
        <span>{t('formBuilder.dependencies')}</span>
        <TooltipComponent
          text={t('formBuilder.dependenciesHelp')}
        />
      </div>

      {!!parameters.dependents && parameters.dependents.length > 0 && (
        <div className='mb-3'>
          <FBRadioGroup
            defaultValue={valueBased ? 'value' : 'definition'}
            horizontal={false}
            options={[
              {
                value: 'definition',
                label: t('formBuilder.anyValueDependency'),
              },
              {
                value: 'value',
                label: (
                  <span className='d-inline-flex align-items-center gap-1'>
                    <span>{t('formBuilder.specificValueDependency')}</span>
                    <TooltipComponent
                      text={t('formBuilder.specificValueDependencyHelp')}
                    />
                  </span>
                ),
              },
            ]}
            onChange={(selection) => {
              if (parameters.dependents) {
                const newDependents = [...parameters.dependents];
                if (selection === 'definition') {
                  parameters.dependents.forEach((possibility, index) => {
                    newDependents[index] = {
                      ...possibility,
                      value: undefined,
                    };
                  });
                } else {
                  parameters.dependents.forEach((possibility, index) => {
                    newDependents[index] = {
                      ...possibility,
                      value: { enum: [] },
                    };
                  });
                }
                onChange({
                  ...parameters,
                  dependents: newDependents,
                });
              }
            }}
          />
        </div>
      )}

      <DependencyWarning parameters={parameters} />

      <div className='d-flex flex-column gap-2'>
        {parameters.dependents?.map((possibility, index) => (
          <DependencyPossibility
            possibility={possibility}
            neighborNames={parameters.neighborNames || []}
            parentEnums={parameters.enum}
            parentType={parameters.type}
            parentName={parameters.name}
            parentSchema={parameters.schema}
            key={`${elementId}_possibility${index}`}
            onChange={(newPossibility: {
              children: Array<string>;
              value?: any;
            }) => {
              const newDependents = parameters.dependents
                ? [...parameters.dependents]
                : [];
              newDependents[index] = newPossibility;
              onChange({
                ...parameters,
                dependents: newDependents,
              });
            }}
            onDelete={() => {
              const newDependents = parameters.dependents
                ? [...parameters.dependents]
                : [];
              onChange({
                ...parameters,
                dependents: [
                  ...newDependents.slice(0, index),
                  ...newDependents.slice(index + 1),
                ],
              });
            }}
          />
        ))}
      </div>

      <button
        type='button'
        className='btn btn-sm btn-outline-primary mt-2'
        onClick={() => {
          const newDependents = parameters.dependents
            ? [...parameters.dependents]
            : [];
          newDependents.push({
            children: [],
            value: valueBased ? { enum: [] } : undefined,
          });
          onChange({
            ...parameters,
            dependents: newDependents,
          });
        }}
        aria-label={t('formBuilder.addDependencyAria')}
        title={t('formBuilder.addDependencyTitle')}
      >
        {t('formBuilder.addDependency')}
      </button>
    </div>
  );
}
