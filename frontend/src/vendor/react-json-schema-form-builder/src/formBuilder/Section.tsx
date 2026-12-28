// Modified for Munkafolyamat-motor. Original: @ginkgo-bioworks/react-json-schema-form-builder 4.1.0,
// Copyright 2020-2026 Ginkgo Bioworks, Inc., Apache License 2.0 (see the LICENSE file of this package).
import {
  memo,
  ReactElement,
  useCallback,
  useEffect,
  useMemo,
  useState,
  type ChangeEvent,
} from 'react';
import {
  closestCenter,
  DndContext,
  DragEndEvent,
  KeyboardSensor,
  PointerSensor,
  useSensor,
  useSensors,
} from '@dnd-kit/core';
import {
  SortableContext,
  sortableKeyboardCoordinates,
  verticalListSortingStrategy,
} from '@dnd-kit/sortable';
import { useI18n } from '../../../../i18n/useI18n';
import AppSelect from '../../../../components/AppSelect';
import ElementActions from './ElementActions';
import Collapse from './Collapse/Collapse';
import CardModal from './CardModal';
import { CardDefaultParameterInputs } from './defaults/defaultInputs';
import TooltipComponent from './Tooltip';
import Add from './Add';
import Card from './Card';
import {
  addCardObj,
  addSectionObj,
  checkForUnsupportedFeatures,
  countElementsFromSchema,
  generateElementComponentsFromSchemas,
  handleDndDragEnd,
} from './utils';
import { getKeyForTitle } from './fieldKey';
import SortableItem from './SortableItem';
import { useElementKeys } from './useElementKeys';
import type { JsonSchema, SectionProps } from './types';

function Section({
  name,
  required,
  schema,
  uischema,
  onChange,
  onNameChange,
  onRequireToggle,
  onDependentsChange,
  onDelete,
  onMoveUp,
  onMoveDown,
  path,
  definitionData,
  definitionUi,
  hideKey,
  reference,
  dependents,
  parent,
  parentProperties,
  neighborNames,
  cardOpen,
  setCardOpen,
  allFormInputs,
  mods,
  categoryHash,
}: SectionProps): ReactElement {
  const { t } = useI18n();
  const sectionSchema = useMemo(() => schema || {}, [schema]);
  const sectionUiSchema = useMemo(() => uischema || {}, [uischema]);
  const schemaData = sectionSchema;

  const unsupportedFeatures = useMemo(
    () =>
      checkForUnsupportedFeatures(schemaData, sectionUiSchema, allFormInputs),
    [schemaData, sectionUiSchema, allFormInputs],
  );

  const elementNum = countElementsFromSchema(schemaData);
  const defaultCollapseStates = useMemo(
    () => [...Array(elementNum)].map(() => false),
    [elementNum],
  );
  const [cardOpenArray, setCardOpenArray] = useState(defaultCollapseStates);
  const [keyName, setKeyName] = useState(name);
  const [modalOpen, setModalOpen] = useState(false);

  useEffect(() => {
    setKeyName(name);
  }, [name]);

  const addProperties = useMemo(
    () => ({
      schema: sectionSchema,
      uischema: sectionUiSchema,
      mods,
      onChange,
      definitionData,
      definitionUi,
      categoryHash,
      onInserted: () => setCardOpenArray([true]),
    }),
    [
      sectionSchema,
      sectionUiSchema,
      mods,
      onChange,
      definitionData,
      definitionUi,
      categoryHash,
    ],
  );

  const hideAddButton = useMemo(
    () =>
      schemaData.properties && Object.keys(schemaData.properties).length !== 0,
    [schemaData.properties],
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

  const childMods = useMemo(
    () => ({
      ...mods,
      deactivatedFormInputs: [...(mods?.deactivatedFormInputs ?? []), ...(mods?.topLevelFormInputs ?? [])],
    }),
    [mods],
  );
  const getElementKeys = useElementKeys();
  const sectionElements = useMemo(() => {
    const elements = generateElementComponentsFromSchemas({
      schemaData: sectionSchema,
      uiSchemaData: sectionUiSchema,
      onChange,
      getElementKeys,
      path,
      definitionData,
      definitionUi,
      cardOpenArray,
      setCardOpenArray,
      allFormInputs,
      mods: childMods,
      categoryHash,
      Card,
      Section,
    });
    const itemIds = elements.map((element: any) => element.key);
    return { elements, itemIds };
  }, [
    sectionSchema,
    sectionUiSchema,
    onChange,
    path,
    definitionData,
    definitionUi,
    cardOpenArray,
    allFormInputs,
    childMods,
    categoryHash,
  ]);

  const handleDragEnd = (event: DragEndEvent) => {
    handleDndDragEnd(event, {
      itemIds: sectionElements.itemIds,
      setCardOpenArray,
      schema: sectionSchema,
      uischema: sectionUiSchema,
      onChange,
      definitionData,
      definitionUi,
      categoryHash,
    });
  };

  const title =
    ((schemaData as JsonSchema).title as string | undefined) ||
    (hideKey ? t('formBuilder.listItem') : keyName);
  const meta = [t('formBuilder.formSection')];
  if (parent) meta.push(t('formBuilder.dependsOn', { name: parent }));

  const handleTitleChange = useCallback(
    (event: ChangeEvent<HTMLInputElement>) => {
      // The item of a list has a fixed key.
      const nextName = hideKey
        ? name
        : getKeyForTitle(event.target.value, name, neighborNames || [], mods);

      if (nextName !== name) {
        setKeyName(nextName);
        onNameChange(nextName);
      }
      onChange(
        {
          ...sectionSchema,
          title: event.target.value,
        },
        sectionUiSchema,
      );
    },
    [
      hideKey,
      mods,
      name,
      neighborNames,
      onChange,
      onNameChange,
      sectionSchema,
      sectionUiSchema,
    ],
  );

  const handleDescriptionChange = useCallback(
    (event: ChangeEvent<HTMLInputElement>) => {
      onChange(
        {
          ...sectionSchema,
          description: event.target.value,
        },
        sectionUiSchema,
      );
    },
    [onChange, sectionSchema, sectionUiSchema],
  );

  const handleReferenceChange = useCallback(
    (nextValue: string) => {
      if (!nextValue) {
        return;
      }

      onChange(sectionSchema, sectionUiSchema, nextValue);
    },
    [onChange, sectionSchema, sectionUiSchema],
  );

  const handleModalSave = useCallback(
    (newComponentProps: { [key: string]: unknown }) => {
      onDependentsChange(
        (newComponentProps.dependents as Array<{
          children: string[];
          value?: unknown;
        }>) || [],
      );
      onChange(sectionSchema, {
        ...sectionUiSchema,
        'ui:column': newComponentProps['ui:column'],
      });
    },
    [onChange, onDependentsChange, sectionSchema, sectionUiSchema],
  );

  const handleAddElem = useCallback(
    (choice: string) => {
      if (choice === 'card') {
        addCardObj(addProperties);
      } else if (choice === 'section') {
        addSectionObj(addProperties);
      }
    },
    [addProperties],
  );

  const handleParentAddElem = useCallback(
    (choice: string) => {
      if (choice === 'card') {
        addCardObj(parentProperties);
      } else if (choice === 'section') {
        addSectionObj(parentProperties);
      }
      setCardOpen(false);
    },
    [hideKey, name, parentProperties, setCardOpen],
  );

  const referenceOptions = useMemo(
    () =>
      Object.keys(definitionData).map((key) => ({
        value: `#/definitions/${key}`,
        label: `#/definitions/${key}`,
      })),
    [definitionData],
  );

  const modalComponentProps = useMemo(
    () => ({
      dependents,
      neighborNames,
      name: keyName,
      schema: sectionSchema,
      type: 'object' as const,
      'ui:column': (sectionUiSchema['ui:column'] as string | undefined) ?? '',
      'ui:options':
        (sectionUiSchema['ui:options'] as Record<string, unknown> | undefined) ??
        ({} as Record<string, unknown>),
    }),
    [dependents, neighborNames, keyName, sectionSchema, sectionUiSchema],
  );

  return (
    <>
      <Collapse
        isOpen={cardOpen}
        toggleCollapse={() => setCardOpen(!cardOpen)}
        title={title}
        meta={meta}
        isRequired={!hideKey && !!required}
        isMovable={!hideKey}
        onMoveUp={onMoveUp}
        onMoveDown={onMoveDown}
        data-testid='section-container'
      >
        <div className='mb-3 d-flex flex-column gap-3'>
          {reference && (
            <div data-testid='section-reference'>
              <label className='form-label fw-semibold'>{t('formBuilder.referenceSection')}</label>
              <AppSelect
                size='sm'
                value={reference}
                onChange={handleReferenceChange}
                options={referenceOptions}
              />
            </div>
          )}

          <div className='row g-3'>
            <div className='col-12 col-md-4' data-testid='section-object-name'>
              <label className='form-label fw-semibold d-flex align-items-center gap-1'>
                {t('formBuilder.sectionObjectName')}
                <TooltipComponent
                  text={
                    mods?.tooltipDescriptions?.cardSectionObjectName ??
                    'The key to the object that will represent this form section.'
                  }
                />
              </label>
              <input
                value={keyName || ''}
                placeholder={t('formBuilder.keyPlaceholder')}
                type='text'
                className='form-control form-control-sm card-text'
                readOnly
                disabled
              />
            </div>

            <div className='col-12 col-md-4' data-testid='section-display-name'>
              <label className='form-label fw-semibold d-flex align-items-center gap-1'>
                {t('formBuilder.sectionDisplayName')}
                <TooltipComponent
                  text={
                    mods?.tooltipDescriptions?.cardSectionDisplayName ??
                    'The name of the form section that will be shown to users of the form.'
                  }
                />
              </label>
              <input
                value={(schemaData.title as string | undefined) || ''}
                placeholder={t('formBuilder.titlePlaceholder')}
                type='text'
                onChange={handleTitleChange}
                className='form-control form-control-sm card-text'
              />
            </div>

            <div className='col-12 col-md-4' data-testid='section-description'>
              <label className='form-label fw-semibold d-flex align-items-center gap-1'>
                {t('formBuilder.sectionDescription')}
                <TooltipComponent
                  text={
                    mods?.tooltipDescriptions?.cardSectionDescription ??
                    'A description of the section which will be visible on the form.'
                  }
                />
              </label>
              <input
                value={(schemaData.description as string | undefined) || ''}
                placeholder={t('formBuilder.descriptionPlaceholder')}
                type='text'
                onChange={handleDescriptionChange}
                className='form-control form-control-sm card-text'
              />
            </div>
          </div>

          {unsupportedFeatures.length > 0 && (
            <div className='alert alert-warning mb-0' role='alert'>
              <div className='fw-semibold mb-1'>{t('formBuilder.unsupportedFeatures')}</div>
              <ul className='mb-0 ps-3'>
                {unsupportedFeatures.map((message, index) => (
                  <li key={`${message}-${index}`}>{message}</li>
                ))}
              </ul>
            </div>
          )}
        </div>

        <DndContext
          sensors={sensors}
          collisionDetection={closestCenter}
          onDragEnd={handleDragEnd}
        >
          <SortableContext
            items={sectionElements.itemIds}
            strategy={verticalListSortingStrategy}
          >
            <div className='form-builder__list'>{sectionElements.elements.map((element: any) => (
              <SortableItem key={element.key} id={element.key}>
                {element}
              </SortableItem>
            ))}</div>
          </SortableContext>
        </DndContext>

        <div>
          {!hideAddButton &&
            mods?.components?.add &&
            mods.components.add(addProperties)}
          {!mods?.components?.add && (
            <Add
              tooltipDescription={
                ((mods || {}).tooltipDescriptions || {}).add as
                  | string
                  | undefined
              }
              addElem={handleAddElem}
              hidden={hideAddButton as boolean}
              labels={mods?.labels}
            />
          )}
        </div>

        <ElementActions
          title={title}
          isSaved={!hideKey && Object.hasOwn(mods?.savedFields ?? {}, name)}
          isRequired={!!required}
          onRequiredToggle={hideKey ? undefined : onRequireToggle}
          onOpenSettings={() => setModalOpen(true)}
          onDelete={onDelete}
        />

        <CardModal
          componentProps={modalComponentProps}
          isOpen={modalOpen}
          onClose={() => setModalOpen(false)}
          onChange={handleModalSave}
          TypeSpecificParameters={CardDefaultParameterInputs}
        />
      </Collapse>

      {!hideKey && mods?.components?.add && mods.components.add(parentProperties)}
      {!hideKey && !mods?.components?.add && (
        <Add
          tooltipDescription={((mods || {}).tooltipDescriptions || {}).add}
          addElem={handleParentAddElem}
          labels={mods?.labels}
        />
      )}
    </>
  );
}

export default memo(Section);
