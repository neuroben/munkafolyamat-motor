// Modified for Munkafolyamat-motor. Original: @ginkgo-bioworks/react-json-schema-form-builder 4.1.0,
// Copyright 2020-2026 Ginkgo Bioworks, Inc., Apache License 2.0 (see the LICENSE file of this package).
import { ReactElement, memo, useCallback, useState } from 'react';
import { useI18n } from '../../../../i18n/useI18n';
import Collapse from './Collapse/Collapse';
import CardModal from './CardModal';
import CardGeneralParameterInputs from './CardGeneralParameterInputs';
import ElementActions from './ElementActions';
import Add from './Add';
import { getInputTypeLabel } from './inputTypeLabel';
import type { CardComponentPropsInternal, CardComponentProps } from './types';

function Card({
  componentProps,
  onChange,
  onDelete,
  onMoveUp,
  onMoveDown,
  TypeSpecificParameters,
  addElem,
  cardOpen,
  setCardOpen,
  allFormInputs,
  mods,
  showObjectNameInput = true,
  addProperties,
}: CardComponentPropsInternal): ReactElement {
  const { t } = useI18n();
  const [modalOpen, setModalOpen] = useState(false);
  const isListItem = Boolean(componentProps.hideKey);
  // A group always has a value, so only its fields can be required.
  const isGroup = componentProps.category === 'conditionalGroup';
  const title =
    componentProps.title ||
    (isListItem ? t('formBuilder.listItem') : componentProps.name);

  const meta = [
    getInputTypeLabel(t, componentProps.category || 'shortAnswer', allFormInputs),
  ];
  if (componentProps.parent) {
    meta.push(t('formBuilder.dependsOn', { name: componentProps.parent }));
  }
  if (componentProps.$ref !== undefined) {
    meta.push(t('formBuilder.isInstanceOfConfigured', { name: String(componentProps.$ref) }));
  }

  const handleRequiredToggle = useCallback(() => {
    onChange({
      ...componentProps,
      required: !componentProps.required,
    });
  }, [onChange, componentProps]);

  return (
    <>
      <Collapse
        isOpen={cardOpen}
        toggleCollapse={() => setCardOpen(!cardOpen)}
        title={title}
        meta={meta}
        isRequired={!isListItem && !!componentProps.required}
        isMovable={!isListItem}
        onMoveUp={onMoveUp}
        onMoveDown={onMoveDown}
        data-testid='card-container'
      >
        <CardGeneralParameterInputs
          parameters={componentProps}
          onChange={onChange}
          allFormInputs={allFormInputs}
          mods={mods}
          showObjectNameInput={showObjectNameInput}
        />

        <ElementActions
          title={title}
          isSaved={!isListItem && Object.hasOwn(mods?.savedFields ?? {}, componentProps.name)}
          isRequired={!!componentProps.required}
          onRequiredToggle={isListItem || isGroup ? undefined : handleRequiredToggle}
          onOpenSettings={() => setModalOpen(true)}
          onDelete={onDelete}
        />

        <CardModal
          componentProps={componentProps as CardComponentProps}
          isOpen={modalOpen}
          onClose={() => setModalOpen(false)}
          onChange={onChange}
          TypeSpecificParameters={TypeSpecificParameters}
        />
      </Collapse>

      {!componentProps.hideKey && mods?.components?.add && mods?.components?.add(addProperties)}
      {!componentProps.hideKey && !mods?.components?.add && addElem && (
        <Add
          tooltipDescription={((mods || {}).tooltipDescriptions || {}).add}
          addElem={addElem}
          labels={mods?.labels}
        />
      )}
    </>
  );
}

export default memo(Card);
