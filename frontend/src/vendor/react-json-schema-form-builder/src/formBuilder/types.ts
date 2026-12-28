// Modified for Munkafolyamat-motor. Original: @ginkgo-bioworks/react-json-schema-form-builder 4.1.0,
// Copyright 2020-2026 Ginkgo Bioworks, Inc., Apache License 2.0 (see the LICENSE file of this package).
import type {
  Dispatch,
  FunctionComponent,
  ReactElement,
  SetStateAction,
} from 'react';

export type DataType =
  | 'string'
  | 'number'
  | 'boolean'
  | 'integer'
  | 'array'
  | 'object'
  | 'null';

export type JsonSchemaProperty = {
  type?: DataType;
  title?: string;
  description?: string;
  default?: string | number | boolean | null;
  enum?: (string | number)[];
  format?: string;
  pattern?: string;
  minLength?: number;
  maxLength?: number;
  minimum?: number;
  maximum?: number;
  exclusiveMinimum?: number;
  exclusiveMaximum?: number;
  multipleOf?: number;
  minItems?: number;
  maxItems?: number;
  items?: JsonSchemaProperty | { [key: string]: unknown };
  properties?: { [key: string]: JsonSchemaProperty };
  required?: string[];
  dependencies?: {
    [key: string]: {
      properties?: { [key: string]: JsonSchemaProperty };
      required?: string[];
      oneOf?: Array<{
        properties: { [key: string]: JsonSchemaProperty };
        required?: string[];
      }>;
    };
  };
  $ref?: string;
  additionalProperties?: boolean | JsonSchemaProperty;
  $id?: string;
  $schema?: string;
  meta?: Record<string, unknown>;
  [key: string]: unknown;
};

export type JsonSchema = JsonSchemaProperty & {
  type: 'object';
  properties?: Record<string, JsonSchemaProperty>;
  definitions?: Record<string, JsonSchemaProperty>;
};

export type UiSchemaProperty = {
  'ui:order'?: string[];
  'ui:widget'?: string;
  'ui:field'?: string;
  'ui:options'?: { [key: string]: unknown };
  'ui:autofocus'?: boolean;
  'ui:autocomplete'?: string;
  'ui:placeholder'?: string;
  'ui:column'?: string;
  items?: UiSchemaProperty | Record<string, unknown>;
  definitions?: Record<string, UiSchemaProperty>;
  [key: string]: unknown;
};

export type UiSchema = UiSchemaProperty & {
  'ui:order'?: string[];
  definitions?: Record<string, UiSchemaProperty>;
  [key: string]: UiSchemaProperty | string[] | unknown;
};

export type Match = {
  types: Array<DataType>;
  widget?: string;
  field?: string;
  format?: string;
  $ref?: boolean;
  enum?: boolean;
};

export type CardComponentProps = {
  name: string;
  required?: boolean;
  hideKey?: boolean;
  definitionData?: Record<string, unknown>;
  definitionUi?: Record<string, unknown>;
  neighborNames?: string[];
  dependents?: {
    children: string[];
    value?: unknown;
  }[];
  dependent?: boolean;
  parent?: string;
  'ui:options'?: Record<string, unknown>;
  category?: string;
  schema?: Record<string, unknown>;
  type?: string;
  'ui:column'?: string;
  minLength?: number;
  maxLength?: number;
  pattern?: string;
  'ui:autofocus'?: boolean;
  'ui:placeholder'?: string;
  minItems?: number;
  maxItems?: number;
  title?: string;
  $ref?: string;
  format?: string;
  'ui:autocomplete'?: string;
  default?: string | number | boolean;
  items?: Record<string, unknown>;
  'ui:*items'?: Record<string, unknown>;
  multipleOf?: number | null;
  minimum?: number | null;
  exclusiveMinimum?: number | null;
  maximum?: number | null;
  exclusiveMaximum?: number | null;
  enum?: (number | string)[];
  description?: string;
  [key: string]: unknown;
};

export type CardComponent = FunctionComponent<{
  parameters: CardComponentProps;
  onChange: (newParams: CardComponentProps) => void;
  mods?: Mods;
}>;

/** @deprecated Use `CardComponentProps` instead */
export type CardComponentPropsType = CardComponentProps;
/** @deprecated Use `CardComponent` instead */
export type CardComponentType = CardComponent;

export type FormInput = {
  displayName: string;
  matchIf: Array<Match>;
  possibleOptions?: Array<string>;
  defaultDataSchema: JsonSchemaProperty | Record<string, unknown>;
  defaultUiSchema: UiSchemaProperty | Record<string, unknown>;
  type: DataType;
  cardBody: CardComponent;
  modalBody?: CardComponent;
};

export type ModLabels = {
  formNameLabel?: string;
  formDescriptionLabel?: string;
  objectNameLabel?: string;
  displayNameLabel?: string;
  descriptionLabel?: string;
  inputTypeLabel?: string;
  addElementLabel?: string;
  addSectionLabel?: string;
};

export type DataOptions = {
  title: string;
  type?: string;
  description?: string;
  $ref?: string;
  default?: string | number;
};

export type DefinitionData = {
  [key: string]: JsonSchemaProperty | Record<string, unknown>;
};

export type AddFormObjectParameters = {
  schema: JsonSchema | Record<string, unknown>;
  uischema: UiSchema | Record<string, unknown>;
  mods?: Mods;
  onChange: (
    schema: JsonSchema | Record<string, unknown>,
    uischema: UiSchema | Record<string, unknown>,
  ) => unknown;
  definitionData: DefinitionData;
  definitionUi: Record<string, UiSchemaProperty>;
  index?: number;
  categoryHash: Record<string, string>;
  /** Runs after a new element was added, so that the list can open it. */
  onInserted?: () => void;
};

export type Mods = {
  /** Keys of the saved fields with their display names. These keys never change. */
  savedFields?: Record<string, string>;
  customFormInputs?: Record<string, FormInput>;
  /** Keys that a new field cannot get, although no listed field has them. */
  reservedFieldNames?: string[];
  /** Field types that cannot be used inside a list or another field. */
  topLevelFormInputs?: string[];
  components?: {
    add?: (
      properties?: AddFormObjectParameters,
    ) => ReactElement | ReactElement[] | [];
  };
  tooltipDescriptions?: {
    add?: string;
    cardObjectName?: string;
    cardDisplayName?: string;
    cardDescription?: string;
    cardInputType?: string;
    cardSectionObjectName?: string;
    cardSectionDisplayName?: string;
    cardSectionDescription?: string;
  };
  labels?: ModLabels;
  showFormHead?: boolean;
  deactivatedFormInputs?: Array<string>;
  newElementDefaultDataOptions?: DataOptions;
  newElementDefaultUiSchema?: UiSchemaProperty | Record<string, unknown>;
};

export type InitParameters = {
  categoryHash?: Record<string, string>;
};

export type InputSelectData = {
  [key: string]: unknown;
  title?: string;
  type?: DataType | string;
  description?: string;
  $ref?: string;
  default?: string | number | boolean | null;
  category?: string;
};

export type FormElement = {
  name?: string;
  required?: boolean;
  $ref?: string;
  schema?: Record<string, unknown>;
  uischema?: Record<string, unknown>;
  dataOptions?: Record<string, unknown>;
  uiOptions?: Record<string, unknown>;
  propType?: 'card' | 'section';
  dependents?: Array<{
    children: string[];
    value?: unknown;
  }>;
  dependent?: boolean;
  parent?: string;
  neighborNames?: string[];
};

export type ElementProps = FormElement & {
  name: string;
  required: boolean;
  propType: 'card' | 'section';
  neighborNames: string[];
};

export type CardProps = {
  dataOptions: Record<string, unknown>;
  uiOptions: Record<string, unknown>;
  $ref?: string;
};

export type CardComponentPropsInternal = {
  componentProps: CardComponentProps;
  onChange: (newComponentProps: CardComponentProps) => void;
  onDelete?: () => void;
  onMoveUp?: () => void;
  onMoveDown?: () => void;
  TypeSpecificParameters: CardComponent;
  addElem?: (choice: string) => void;
  cardOpen: boolean;
  setCardOpen: (newState: boolean) => void;
  allFormInputs: { [key: string]: FormInput };
  mods?: Mods;
  showObjectNameInput?: boolean;
  addProperties: AddFormObjectParameters;
};

export type SectionProps = {
  name: string;
  required?: boolean;
  schema?: { [key: string]: unknown };
  uischema?: { [key: string]: unknown };
  onChange: (
    schema: { [key: string]: unknown },
    uischema: { [key: string]: unknown },
    newRef?: string,
  ) => void;
  onNameChange: (newName: string) => void;
  onRequireToggle: () => void;
  onDependentsChange: (
    newDependents: Array<{ children: string[]; value?: unknown }>,
  ) => void;
  onDelete?: () => void;
  onMoveUp?: () => void;
  onMoveDown?: () => void;
  path: string;
  definitionData: { [key: string]: any };
  definitionUi: { [key: string]: any };
  hideKey?: boolean;
  reference?: string;
  dependents: Array<{ children: string[]; value?: unknown }>;
  dependent?: boolean;
  parent?: string;
  parentProperties: AddFormObjectParameters;
  neighborNames?: string[];
  cardOpen: boolean;
  setCardOpen: (newState: boolean) => void;
  allFormInputs: { [key: string]: FormInput };
  mods?: Mods;
  categoryHash: { [key: string]: string };
};

export type CardModal = FunctionComponent<{
  componentProps: CardComponentProps;
  onChange: (newComponentProps: CardComponentProps) => void;
  isOpen: boolean;
  onClose: () => void;
  TypeSpecificParameters: CardComponent;
}>;

export type Card = FunctionComponent<CardComponentPropsInternal>;
export type Section = FunctionComponent<SectionProps>;

export type StateSetter<T> = Dispatch<SetStateAction<T>>;
