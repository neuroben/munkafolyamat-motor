import { FC, useMemo, useRef, useState } from 'react'
import Form from '@rjsf/react-bootstrap'
import validator from '@rjsf/validator-ajv8'
import { FORM_LIST_TEMPLATES } from '../utils/formListTemplates'
import {
  FormBuilder as JsonSchemaTemplateBuilder,
  addCardObj,
  type AddFormObjectParameters,
  type Mods,
} from '@ginkgo-bioworks/react-json-schema-form-builder'
import ActionDialog from '../components/ActionDialog'
import InfoTooltip from '../components/InfoTooltip'
import TemplateRolesSection from '../components/TemplateRolesSection'
import TemplateStepsSection from '../components/TemplateStepsSection'
import WorkflowFilesField from '../components/WorkflowFilesField'
import { createConditionalGroupInput } from '../components/conditionalGroupBuilderInput'
import { workflowFilesFormInput } from '../components/WorkflowFilesBuilderInput'
import { useTemplateBuilderPageHook } from '../hooks/useTemplateBuilderPageHook'
import { useI18n } from '../i18n/useI18n'
import { paths } from '../router/paths'
import { repairOptionLists } from '../utils/optionLists'
import { WORKFLOW_FILES_UI_FIELD } from '../types'
import './TemplateBuilder.css'

const previewFields = { [WORKFLOW_FILES_UI_FIELD]: WorkflowFilesField }

const parseJsonObject = (rawValue: string): Record<string, unknown> | null => {
  try {
    const parsed = JSON.parse(rawValue) as unknown
    if (typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed)) {
      return parsed as Record<string, unknown>
    }
  } catch {
    return null
  }

  return null
}

/** Tells the styles how tall the preview is (see `--preview-height`). */
const trackHeight = (element: HTMLElement): (() => void) => {
  const observer = new ResizeObserver(() => {
    element.style.setProperty('--preview-height', `${element.offsetHeight}px`)
  })
  observer.observe(element)
  return () => observer.disconnect()
}

const readText = (value: unknown): string => (typeof value === 'string' ? value : '')

const TemplateBuilder: FC = () => {
  const { t } = useI18n()
  const importRef = useRef<HTMLTextAreaElement>(null)
  const [previewState, setPreviewState] = useState<{ key: string; data: Record<string, unknown> }>({ key: '', data: {} })
  const {
    roleSlots,
    addRoleSlot,
    updateRoleSlot,
    commitRoleLabel,
    removeRoleSlot,
    defaultAssignments,
    setDefaultAssignmentForRole,
    stateSlots,
    addStateSlot,
    updateStateSlot,
    removeStateSlot,
    schema,
    uischema,
    savedFields,
    versionNumber,
    handleBuilderChange,
    onSaveTemplate,
    onOpenPermissions,
    onExport,
    onImport,
    isImportModalOpen,
    setIsImportModalOpen,
    importText,
    setImportText,
    isTemplateLoading,
    isLoadFailed,
    isSaving,
    isNewTemplate,
    hasUnsavedChanges,
    canOpenPermissions,
    blocker,
    navigate,
  } = useTemplateBuilderPageHook()

  const formBuilderMods = useMemo<Mods>(
    () => ({
      customFormInputs: {
        ...workflowFilesFormInput,
        ...createConditionalGroupInput(t('templateBuilder.groupSwitchDefault')),
      },
      // Permission rules know the fields of the top level only.
      topLevelFormInputs: ['conditionalGroup'],
      savedFields,
      // The name and the description are at the top of the page.
      showFormHead: false,
      newElementDefaultDataOptions: { title: t('templateBuilder.newFieldTitle'), type: 'string', default: '' },
      components: {
        add: (properties?: AddFormObjectParameters) => {
          const fieldCount = Object.keys((properties?.schema.properties as object | undefined) ?? {}).length
          const isLast = properties?.index === undefined || properties.index >= fieldCount - 1
          const add = (): void => {
            if (properties) addCardObj(properties)
          }

          return isLast ? (
            <button type="button" className="btn btn-link btn-sm form-builder__add-last" onClick={add}>
              + {t('templateBuilder.addField')}
            </button>
          ) : (
            <div className="form-builder__insert">
              <button
                type="button"
                title={t('templateBuilder.insertField')}
                aria-label={t('templateBuilder.insertField')}
                onClick={add}
              >
                <svg viewBox="0 0 12 12" width="10" height="10" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true">
                  <path d="M6 1.5v9M1.5 6h9" />
                </svg>
              </button>
            </div>
          )
        },
      },
    }),
    [savedFields, t],
  )

  const parsedSchema = useMemo(() => parseJsonObject(schema), [schema])
  const previewSchema = useMemo(() => repairOptionLists(parsedSchema), [parsedSchema])
  const previewUiSchema = useMemo(() => parseJsonObject(uischema) ?? {}, [uischema])
  const previewKey = `${schema}::${uischema}`

  const setSchemaText = (key: 'title' | 'description', value: string): void => {
    const { [key]: _previous, ...rest } = parsedSchema ?? {}
    handleBuilderChange(JSON.stringify(value ? { ...rest, [key]: value } : rest), uischema)
  }

  const closeImport = (): void => {
    setIsImportModalOpen(false)
    setImportText('')
  }

  if (isTemplateLoading) {
    return (
      <div className="app-page--wide app-flow d-flex align-items-center gap-2" role="status">
        <div className="spinner-border spinner-border-sm" aria-hidden="true" />
        <span>{t('templateBuilder.loadingTemplate')}</span>
      </div>
    )
  }

  const heading = t(isNewTemplate ? 'templateBuilder.titleCreate' : 'templateBuilder.titleEdit')

  // An empty editor would look like an empty template.
  if (isLoadFailed) {
    return (
      <div className="app-page--wide app-flow">
        <h1 className="h3 mb-3">{heading}</h1>
        <p>{t('templateBuilder.loadFailedHint')}</p>
        <button type="button" className="btn btn-outline-secondary" onClick={() => navigate(paths.templates())}>
          {t('templateBuilder.backToTemplates')}
        </button>
      </div>
    )
  }

  return (
    <div className="app-page--wide app-flow template-builder">
      {/* A change made during the save would be lost or create the template twice. */}
      <header inert={isSaving}>
        <div className="template-builder__title">
          <h1 className="h3 mb-0">{heading}</h1>
          {versionNumber !== null && (
            <span className="text-muted">{t('templateBuilder.version', { version: versionNumber })}</span>
          )}
          <div className="template-builder__title-actions">
            <button type="button" className="btn btn-link btn-sm" onClick={() => void onExport()}>
              {t('templateBuilder.export')}
            </button>
            <button type="button" className="btn btn-link btn-sm" onClick={() => setIsImportModalOpen(true)}>
              {t('templateBuilder.import')}
            </button>
          </div>
        </div>
        <div className="template-builder__basics">
          <div>
            <label className="form-label" htmlFor="template-name">{t('templateBuilder.templateName')}</label>
            <input
              id="template-name"
              type="text"
              className="form-control"
              value={readText(parsedSchema?.title)}
              onChange={(event) => setSchemaText('title', event.target.value)}
            />
          </div>
          <div>
            <label className="form-label" htmlFor="template-description">{t('templateBuilder.templateDescription')}</label>
            <input
              id="template-description"
              type="text"
              className="form-control"
              value={readText(parsedSchema?.description)}
              onChange={(event) => setSchemaText('description', event.target.value)}
            />
          </div>
        </div>
      </header>

      <div className="template-builder__columns" inert={isSaving}>
        <TemplateRolesSection
          roleSlots={roleSlots}
          defaultAssignments={defaultAssignments}
          onAdd={addRoleSlot}
          onLabelChange={(index, label) => updateRoleSlot(index, { label })}
          onLabelCommit={commitRoleLabel}
          onRemove={removeRoleSlot}
          onAssign={setDefaultAssignmentForRole}
        />
        <TemplateStepsSection
          roleSlots={roleSlots}
          stateSlots={stateSlots}
          onAdd={addStateSlot}
          onUpdate={updateStateSlot}
          onRemove={removeStateSlot}
        />
      </div>

      <div className="template-builder__columns" inert={isSaving}>
        <section aria-labelledby="template-fields-title">
          <h2 id="template-fields-title" className="h5 mb-3">{t('templateBuilder.fieldsTitle')}</h2>
          <JsonSchemaTemplateBuilder
            schema={schema}
            uischema={uischema}
            onChange={handleBuilderChange}
            mods={formBuilderMods}
          />
        </section>

        <section ref={trackHeight} className="template-builder__preview" aria-labelledby="template-preview-title">
          <h2 id="template-preview-title" className="h5 mb-3">
            {t('templateBuilder.previewTitle')} <InfoTooltip text={t('templateBuilder.previewHelp')} />
          </h2>
          {previewSchema ? (
            <Form
              key={previewKey}
              schema={previewSchema}
              uiSchema={previewUiSchema}
              formData={previewState.key === previewKey ? previewState.data : {}}
              validator={validator}
              fields={previewFields}
              templates={FORM_LIST_TEMPLATES}
              formContext={{}}
              onChange={({ formData }) => setPreviewState({ key: previewKey, data: formData as Record<string, unknown> })}
            >
              <div />
            </Form>
          ) : (
            <p className="text-muted">{t('templateBuilder.previewUnavailable')}</p>
          )}
        </section>
      </div>

      <div className="app-action-bar">
        <button type="button" className="btn btn-outline-secondary" onClick={() => navigate(paths.templates())}>
          {t('common.cancel')}
        </button>
        <span className="app-action-bar__status" role="status">
          {hasUnsavedChanges ? t('formViewer.unsavedMessage') : ''}
        </span>
        {canOpenPermissions ? (
          <button type="button" className="btn btn-outline-secondary" onClick={onOpenPermissions}>
            {t('templates.permissions')}
          </button>
        ) : (
          <span className="template-builder__hint">{t('templateBuilder.saveFirstForPermissions')}</span>
        )}
        <button
          type="button"
          className="btn btn-primary"
          onClick={() => void onSaveTemplate()}
          disabled={!hasUnsavedChanges || isSaving}
        >
          {isSaving
            ? t('formViewer.saving')
            : t(isNewTemplate ? 'templateBuilder.saveTemplate' : 'templateBuilder.saveVersion')}
        </button>
      </div>

      {isImportModalOpen && (
        <ActionDialog
          title={t('templateBuilder.importSchemaTitle')}
          confirmLabel={t('templateBuilder.import')}
          isWide
          confirmDisabled={!importText.trim()}
          initialFocusRef={importRef}
          onClose={closeImport}
          onConfirm={onImport}
        >
          <label className="form-label" htmlFor="template-import">{t('templateBuilder.importSchemaLabel')}</label>
          <textarea
            id="template-import"
            ref={importRef}
            className="form-control font-monospace"
            rows={10}
            value={importText}
            onChange={(event) => setImportText(event.target.value)}
          />
          <p className="text-muted small mt-2 mb-0">{t('templateBuilder.importSchemaHelp')}</p>
        </ActionDialog>
      )}

      {blocker.state === 'blocked' && (
        <ActionDialog
          role="alertdialog"
          title={t('formViewer.leaveUnsavedTitle')}
          confirmLabel={t('formViewer.discardAndLeave')}
          confirmVariant="danger"
          cancelLabel={t('formViewer.keepEditing')}
          onClose={() => blocker.reset?.()}
          onConfirm={() => blocker.proceed?.()}
        >
          <p className="mb-0">{t('templateBuilder.leaveUnsavedMessage')}</p>
        </ActionDialog>
      )}
    </div>
  )
}

export default TemplateBuilder
