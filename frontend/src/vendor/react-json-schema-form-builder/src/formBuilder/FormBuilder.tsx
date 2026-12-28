// Modified for Munkafolyamat-motor. Original: @ginkgo-bioworks/react-json-schema-form-builder 4.1.0,
// Copyright 2020-2026 Ginkgo Bioworks, Inc., Apache License 2.0 (see the LICENSE file of this package).
import {
  ReactElement,
  useEffect,
  useState,
  useMemo,
  useCallback,
  memo,
} from 'react';
import {
  DndContext,
  closestCenter,
  KeyboardSensor,
  PointerSensor,
  useSensor,
  useSensors,
  DragEndEvent,
} from '@dnd-kit/core';
import {
  SortableContext,
  sortableKeyboardCoordinates,
  verticalListSortingStrategy,
} from '@dnd-kit/sortable';
import Card from './Card';
import Section from './Section';
import Add from './Add';
import {
  parse,
  stringify,
  checkForUnsupportedFeatures,
  generateElementComponentsFromSchemas,
  addCardObj,
  addSectionObj,
  handleDndDragEnd,
  countElementsFromSchema,
  generateCategoryHash,
  excludeKeys,
} from './utils';
import SortableItem from './SortableItem';
import { useElementKeys } from './useElementKeys';
import DEFAULT_FORM_INPUTS from './defaults/defaultFormInputs';
import { useI18n } from '../../../../i18n/useI18n';
import type {
  Mods,
  InitParameters,
  AddFormObjectParameters,
  JsonSchema,
  UiSchema,
  DefinitionData,
  UiSchemaProperty,
} from './types';

function FormBuilder({
  schema,
  uischema,
  onMount,
  onChange,
  mods,
  className,
}: {
  schema: string;
  uischema: string;
  onMount?: (parameters: InitParameters) => any;
  onChange: (schema: string, uischema: string) => any;
  mods?: Mods;
  className?: string;
}): ReactElement {
  const { t } = useI18n();
  // Parse schema and ensure it has type: 'object' (immutably)
  const schemaData = useMemo(() => {
    const parsed = parse(schema) as JsonSchema;
    return { ...parsed, type: 'object' as const };
  }, [schema]);

  const uiSchemaData = useMemo(() => parse(uischema) as UiSchema, [uischema]);

  const allFormInputs = useMemo(
    () =>
      excludeKeys(
        Object.assign(
          {},
          DEFAULT_FORM_INPUTS,
          (mods && mods.customFormInputs) || {},
        ),
        mods && mods.deactivatedFormInputs,
      ),
    [mods],
  );

  const unsupportedFeatures = useMemo(
    () => checkForUnsupportedFeatures(schemaData, uiSchemaData, allFormInputs),
    [schemaData, uiSchemaData, allFormInputs],
  );

  const elementNum = countElementsFromSchema(schemaData);
  const defaultCollapseStates = useMemo(
    () => [...Array(elementNum)].map(() => false),
    [elementNum],
  );
  const [cardOpenArray, setCardOpenArray] = useState(defaultCollapseStates);

  const categoryHash = useMemo(
    () => generateCategoryHash(allFormInputs),
    [allFormInputs],
  );

  const [isFirstRender, setIsFirstRender] = useState(true);

  // Memoized onChange handler for schema changes
  const handleSchemaChange = useCallback(
    (
      newSchema: { [key: string]: any },
      newUiSchema: { [key: string]: any },
    ) => {
      onChange(stringify(newSchema), stringify(newUiSchema));
    },
    [onChange],
  );

  // Memoized onChange handler for element components to avoid recreating on every render
  const handleElementChange = useCallback(
    (
      newSchema: { [key: string]: any },
      newUiSchema: { [key: string]: any },
    ) => {
      onChange(stringify(newSchema), stringify(newUiSchema));
    },
    [onChange],
  );

  const addProperties = useMemo<AddFormObjectParameters>(
    () => ({
      schema: schemaData as JsonSchema,
      uischema: uiSchemaData as UiSchema,
      mods,
      onChange: handleSchemaChange,
      definitionData: (schemaData.definitions || {}) as DefinitionData,
      definitionUi: (uiSchemaData.definitions || {}) as Record<
        string,
        UiSchemaProperty
      >,
      categoryHash,
      onInserted: () => setCardOpenArray([true]),
    }),
    [schemaData, uiSchemaData, mods, handleSchemaChange, categoryHash],
  );

  const hideAddButton = useMemo(
    () =>
      schemaData.properties && Object.keys(schemaData.properties).length !== 0,
    [schemaData],
  );

  const sensors = useSensors(
    useSensor(PointerSensor, {
      activationConstraint: {
        distance: 8,
      },
    }),
    useSensor(KeyboardSensor, {
      coordinateGetter: sortableKeyboardCoordinates,
    }),
  );

  useEffect(() => {
    if (isFirstRender) {
      if (onMount)
        onMount({
          categoryHash,
        });
      setIsFirstRender(false);
    }
  }, [isFirstRender, onMount, categoryHash]);

  const getElementKeys = useElementKeys();
  const formElements = useMemo(() => {
    const elements = generateElementComponentsFromSchemas({
      schemaData,
      uiSchemaData,
      onChange: handleElementChange,
      definitionData: schemaData.definitions,
      definitionUi: uiSchemaData.definitions,
      getElementKeys,
      path: 'root',
      cardOpenArray,
      setCardOpenArray,
      allFormInputs,
      mods,
      categoryHash,
      Card,
      Section,
    });
    const itemIds = elements.map((element: any) => element.key);
    return { elements, itemIds };
  }, [
    schemaData,
    uiSchemaData,
    handleElementChange,
    cardOpenArray,
    allFormInputs,
    mods,
    categoryHash,
  ]);

  const handleDragEnd = (event: DragEndEvent) => {
    handleDndDragEnd(event, {
      itemIds: formElements.itemIds,
      setCardOpenArray,
      schema: schemaData,
      uischema: uiSchemaData,
      onChange: handleSchemaChange,
      definitionData: schemaData.definitions,
      definitionUi: uiSchemaData.definitions,
      categoryHash,
    });
  };

  return (
    <div className={`form-builder ${className || ''}`.trim()}>
      {unsupportedFeatures.length > 0 && (
        <div className='alert alert-warning mb-3'>
          <div className='fw-semibold'>{t('formBuilder.unsupportedFeatures')}</div>
          <ul className='mb-0 ps-3'>
            {unsupportedFeatures.map((message, index) => (
              <li key={index}>{message}</li>
            ))}
          </ul>
        </div>
      )}

      {(!mods || mods.showFormHead !== false) && (
        <div
          className='card border mx-auto mb-3'
          data-testid='form-head'
          style={{ maxWidth: '800px' }}
        >
          <div className='card-body p-3'>
            <div className='row g-3'>
              <div className='col-12 col-sm-6'>
                <label className='form-label fw-semibold small' data-testid='form-name-label'>
                  {mods?.labels?.formNameLabel ?? t('formBuilder.formNameLabel')}
                </label>
                <input
                  className='form-control form-control-sm'
                  value={(schemaData as JsonSchema).title || ''}
                  placeholder={t('formBuilder.formNamePlaceholder')}
                  type='text'
                  onChange={(ev) => {
                    onChange(
                      stringify({
                        ...schemaData,
                        title: ev.target.value,
                      }),
                      uischema,
                    );
                  }}
                />
              </div>

              <div className='col-12 col-sm-6'>
                <label
                  className='form-label fw-semibold small'
                  data-testid='form-description-label'
                >
                  {mods?.labels?.formDescriptionLabel ?? t('formBuilder.formDescriptionLabel')}
                </label>
                <input
                  className='form-control form-control-sm'
                  value={(schemaData as JsonSchema).description || ''}
                  placeholder={t('formBuilder.formDescriptionPlaceholder')}
                  type='text'
                  onChange={(ev) =>
                    onChange(
                      stringify({
                        ...schemaData,
                        description: ev.target.value,
                      }),
                      uischema,
                    )
                  }
                />
              </div>
            </div>
          </div>
        </div>
      )}

      <div className='form-builder__list' data-testid='form-body'>
        <DndContext
          sensors={sensors}
          collisionDetection={closestCenter}
          onDragEnd={handleDragEnd}
        >
          <SortableContext
            items={formElements.itemIds}
            strategy={verticalListSortingStrategy}
          >
            {formElements.elements.map((element: any) => (
              <SortableItem key={element.key} id={element.key}>
                {element}
              </SortableItem>
            ))}
          </SortableContext>
        </DndContext>
      </div>

      <div className='form-footer'>
        {!hideAddButton &&
          mods?.components?.add &&
          mods.components.add(addProperties)}
        {!mods?.components?.add && (
          <Add
            tooltipDescription={((mods || {}).tooltipDescriptions || {}).add}
            labels={mods?.labels ?? {}}
            addElem={(choice: string) => {
              if (choice === 'card') {
                addCardObj(addProperties);
              } else if (choice === 'section') {
                addSectionObj(addProperties);
              }
            }}
            hidden={hideAddButton}
          />
        )}
      </div>
    </div>
  );
}

export default memo(FormBuilder);
