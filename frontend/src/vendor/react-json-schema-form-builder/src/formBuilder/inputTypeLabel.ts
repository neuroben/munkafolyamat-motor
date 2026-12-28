import type { FormInput } from './types';

const LABEL_KEYS: Record<string, string> = {
  shortAnswer: 'formBuilder.inputTypeShortAnswer',
  password: 'formBuilder.inputTypePassword',
  longAnswer: 'formBuilder.inputTypeLongAnswer',
  integer: 'formBuilder.inputTypeInteger',
  number: 'formBuilder.inputTypeNumber',
  array: 'formBuilder.inputTypeArray',
  ref: 'formBuilder.inputTypeReference',
  dateTime: 'formBuilder.inputTypeDateTime',
  date: 'formBuilder.inputTypeDate',
  time: 'formBuilder.inputTypeTime',
  checkbox: 'formBuilder.inputTypeCheckbox',
  radio: 'formBuilder.inputTypeRadio',
  checkboxGroup: 'formBuilder.inputTypeCheckboxGroup',
  dropdown: 'formBuilder.inputTypeDropdown',
  workflowFiles: 'formBuilder.inputTypeFile',
  conditionalGroup: 'formBuilder.inputTypeConditionalGroup',
};

export const getInputTypeLabel = (
  t: (key: string) => string,
  category: string,
  allFormInputs: { [key: string]: FormInput },
): string => {
  const key = LABEL_KEYS[category];
  return key ? t(key) : (allFormInputs[category]?.displayName ?? category);
};
