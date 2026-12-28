// Modified for Munkafolyamat-motor. Original: @ginkgo-bioworks/react-json-schema-form-builder 4.1.0,
// Copyright 2020-2026 Ginkgo Bioworks, Inc., Apache License 2.0 (see the LICENSE file of this package).
﻿import React, { ReactElement } from 'react';
import {
  generateElementComponentsFromSchemas,
  countElementsFromSchema,
  addCardObj,
  addSectionObj,
} from './utils';
import Card from './Card';
import Section from './Section';
import Add from './Add';
import DEFAULT_FORM_INPUTS from './defaults/defaultFormInputs';
import type { Mods } from './types';
import { useI18n } from '../../../../i18n/useI18n';

interface CardGalleryProps {
  definitionSchema: { [key: string]: any };
  definitionUiSchema: { [key: string]: any };
  onChange: (
    schema: { [key: string]: any },
    uischema: { [key: string]: any },
  ) => void;
  mods?: Mods;
  categoryHash: { [key: string]: string };
}

export default function CardGallery({
  definitionSchema,
  definitionUiSchema,
  onChange,
  mods,
  categoryHash,
}: CardGalleryProps): ReactElement {
  const { t } = useI18n();
  const elementNum = countElementsFromSchema({
    properties: definitionSchema,
  });
  const defaultCollapseStates = [...Array(elementNum)].map(() => false);
  const [cardOpenArray, setCardOpenArray] = React.useState(
    defaultCollapseStates,
  );
  const allFormInputs = Object.assign(
    {},
    DEFAULT_FORM_INPUTS,
    (mods && mods.customFormInputs) || {},
  );
  const componentArr = generateElementComponentsFromSchemas({
    schemaData: { properties: definitionSchema },
    uiSchemaData: definitionUiSchema,
    onChange: (newDefinitions, newDefinitionUis) => {
      const oldUi = newDefinitionUis;
      const newUi: { [key: string]: any } = {};

      Object.keys(oldUi).forEach((definedUi) => {
        if (!['definitions', 'ui:order'].includes(definedUi))
          newUi[definedUi] = oldUi[definedUi];
      });
      onChange(newDefinitions.properties, newUi);
    },
    path: 'definitions',
    definitionData: definitionSchema,
    definitionUi: definitionUiSchema,
    cardOpenArray,
    setCardOpenArray,
    allFormInputs,
    mods,
    categoryHash,
    Card,
    Section,
  }).map((element: any) => (
    <div
      key={typeof element.key === 'string' ? element.key : ''}
      data-testid='form-gallery-container'
    >
      {element}
    </div>
  ));

  const hideAddButton =
    !!definitionSchema && Object.keys(definitionSchema).length !== 0;

  const addProperties = {
    schema: { properties: definitionSchema },
    uischema: definitionUiSchema,
    mods: mods,
    onChange: (
      newDefinitions: { [key: string]: any },
      newDefinitionUis: { [key: string]: any },
    ) => {
      const oldUi = newDefinitionUis;
      const newUi: { [key: string]: any } = {};

      Object.keys(oldUi).forEach((definedUiSchemaKey) => {
        if (!['definitions', 'ui:order'].includes(definedUiSchemaKey))
          newUi[definedUiSchemaKey] = oldUi[definedUiSchemaKey];
      });
      onChange(newDefinitions.properties, newUi);
    },
    definitionData: definitionSchema,
    definitionUi: definitionUiSchema,
    categoryHash,
  };

  return (
    <div
      className='d-flex flex-column gap-2 mx-auto'
      style={{ maxWidth: '800px' }}
      data-testid='form-gallery'
    >
      {componentArr}
      {componentArr.length === 0 && (
        <div className='text-muted small'>
          {t('formBuilder.noComponentsInDefinitions')}
        </div>
      )}
      <div>
        {!hideAddButton &&
          mods?.components?.add &&
          mods.components.add(addProperties)}
        {!mods?.components?.add && (
          <Add
            tooltipDescription={((mods || {}).tooltipDescriptions || {}).add}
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
