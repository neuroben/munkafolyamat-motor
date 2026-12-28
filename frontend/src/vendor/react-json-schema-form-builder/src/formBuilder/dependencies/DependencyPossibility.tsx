// Modified for Munkafolyamat-motor. Original: @ginkgo-bioworks/react-json-schema-form-builder 4.1.0,
// Copyright 2020-2026 Ginkgo Bioworks, Inc., Apache License 2.0 (see the LICENSE file of this package).
import { ReactElement } from 'react';
import Tooltip from '../Tooltip';
import CardSelector from './CardSelector';
import ValueSelector from './ValueSelector';
import { useI18n } from '../../../../../i18n/useI18n';

// a possible dependency
export default function DependencyPossibility({
  possibility,
  neighborNames,
  onChange,
  onDelete,
  parentEnums,
  parentType,
  parentName,
  parentSchema,
}: {
  possibility: {
    children: Array<string>;
    value?: any;
  };
  neighborNames: Array<string>;
  onChange: (newPossibility: { children: Array<string>; value?: any }) => void;
  onDelete: () => void;
  parentEnums?: Array<string | number>;
  parentType?: string;
  parentName?: string;
  parentSchema?: any;
}): ReactElement {
  const { t } = useI18n();
  return (
    <div className='border-top pt-3'>
      <div>
        <div className='d-flex justify-content-between align-items-start gap-3'>
          <div className='flex-grow-1'>
            <div className='fw-semibold small d-flex align-items-center gap-1 mb-2'>
              <span>{t('formBuilder.displayFollowing')}</span>
              <Tooltip
                text={t('formBuilder.displayFollowingHelp')}
              />
            </div>
            <CardSelector
              possibleChoices={
                neighborNames.filter((name) => name !== parentName) || []
              }
              chosenChoices={possibility.children}
              onChange={(chosenChoices: Array<string>) =>
                onChange({ ...possibility, children: [...chosenChoices] })
              }
              placeholder={t('formBuilder.chooseDependentPlaceholder')}
            />

            <div className='fw-semibold small mt-3 mb-2'>
              {possibility.value
                ? t('formBuilder.dependencyIfHasSpecificValue', { name: parentName ?? '' })
                : t('formBuilder.dependencyIfHasValue', { name: parentName ?? '' })}
            </div>
            {possibility.value && (
              <ValueSelector
                possibility={possibility}
                onChange={(newPossibility: {
                  children: Array<string>;
                  value?: any;
                }) => onChange(newPossibility)}
                parentEnums={parentEnums}
                parentType={parentType}
                parentName={parentName}
                parentSchema={parentSchema}
              />
            )}
          </div>

          <button
            type='button'
            className='btn btn-sm btn-outline-danger'
            onClick={() => onDelete()}
            aria-label={t('formBuilder.deleteDependencyAria')}
          >
            x
          </button>
        </div>
      </div>
    </div>
  );
}
