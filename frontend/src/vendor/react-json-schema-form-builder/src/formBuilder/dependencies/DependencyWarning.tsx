// Modified for Munkafolyamat-motor. Original: @ginkgo-bioworks/react-json-schema-form-builder 4.1.0,
// Copyright 2020-2026 Ginkgo Bioworks, Inc., Apache License 2.0 (see the LICENSE file of this package).
import { ReactElement } from 'react';
import Tooltip from '../Tooltip';
import { useI18n } from '../../../../../i18n/useI18n';

interface DependencyWarningProps {
  parameters: {
    [key: string]: any;
    name?: string;
    dependents?: Array<{
      children: Array<string>;
      value?: any;
    }>;
    type?: string;
    enum?: Array<string | number>;
    neighborNames?: Array<string>;
    schema?: string;
  };
}

// warning message if not all possibilities specified
export default function DependencyWarning({
  parameters,
}: DependencyWarningProps): ReactElement | null {
  const { t } = useI18n();
  if (
    parameters.enum &&
    parameters.dependents &&
    parameters.dependents.length &&
    parameters.dependents[0].value
  ) {
    // get the set of defined enum values
    const definedVals = new Set([]);
    (parameters.dependents || []).forEach((possibility) => {
      if (possibility.value && possibility.value.enum)
        possibility.value.enum.forEach((val: never) => definedVals.add(val));
    });
    const undefinedVals: never[] = [];
    if (Array.isArray(parameters.enum))
      parameters.enum.forEach((val) => {
        if (!definedVals.has(val as never)) undefinedVals.push(val as never);
      });
    if (undefinedVals.length === 0) return null;
    return (
      <>
        <p>
          {t('formBuilder.warningMissingDependencyValues')}{' '}
          <Tooltip
            text={t('formBuilder.warningMissingDependencyValuesHelp')}
          />
        </p>

        <ul>
          {undefinedVals.map((val, index) => (
            <li key={index}>{val}</li>
          ))}
        </ul>
      </>
    );
  }

  return null;
}
