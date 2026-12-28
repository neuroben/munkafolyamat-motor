import { FC, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react'
import Form from '@rjsf/react-bootstrap'
import validator from '@rjsf/validator-ajv8'
import { FORM_LIST_TEMPLATES } from '../utils/formListTemplates'
import { Link, useParams } from 'react-router'
import { paths } from '../router/paths'
import { useUnsavedChangesGuard } from '../hooks/useUnsavedChangesGuard'
import { deleteWorkflowFieldFile, uploadWorkflowFieldFiles } from '../api/workflowFiles'
import ActionDialog from '../components/ActionDialog'
import AppSelect from '../components/AppSelect'
import FormAccessDeniedState from '../components/FormAccessDeniedState'
import FormPrintDialog from '../components/FormPrintDialog'
import FormPrintPreviewModal from '../components/FormPrintPreviewModal'
import FormViewerSidebar from '../components/FormViewerSidebar'
import InstanceCommentThread from '../components/InstanceCommentThread'
import InstanceHistoryTimeline from '../components/InstanceHistoryTimeline'
import WorkflowFilesField from '../components/WorkflowFilesField'
import { UserContext } from '../context/UserContext'
import { useToast } from '../context/ToastContext'
import { useFormViewerPageHook } from '../hooks/useFormViewerPageHook'
import { useI18n } from '../i18n/useI18n'
import { WORKFLOW_FILES_UI_FIELD } from '../types'
import { buildPrintableRenderSections, buildPrintableSections, getAllPrintableFieldPaths } from '../utils/formPrintUtils'
import { collectStagedFiles, getValueAtPath, normalizeFileEntries, setValueAtPath } from '../utils/workflowFileState'
import type { WorkflowFileEntry } from '../types'
import './FormViewer.css'

const FormViewer: FC = () => {
  const { templateId: id, instanceId } = useParams<{ templateId?: string; instanceId?: string }>()
  const context = useContext(UserContext)
  const currentUser = context?.currentUser ?? null
  const { addToast } = useToast()
  const { locale, t } = useI18n()
  const [isRejectModalOpen, setIsRejectModalOpen] = useState<boolean>(false)
  const [isCloseApproveModalOpen, setIsCloseApproveModalOpen] = useState<boolean>(false)
  const [isForwardTargetModalOpen, setIsForwardTargetModalOpen] = useState<boolean>(false)
  const [isPrintDialogOpen, setIsPrintDialogOpen] = useState<boolean>(false)
  const [isPrintPreviewOpen, setIsPrintPreviewOpen] = useState<boolean>(false)
  const [printPreviewAutoExportPdf, setPrintPreviewAutoExportPdf] = useState<boolean>(false)
  const [rejectComment, setRejectComment] = useState<string>('')
  const [rejectTargetIndex, setRejectTargetIndex] = useState<number>(0)
  const [forwardTargetIndex, setForwardTargetIndex] = useState<number>(0)
  const [approvalRoleChoice, setApprovalRoleChoice] = useState<string>('')
  const [selectedPrintFieldPaths, setSelectedPrintFieldPaths] = useState<string[]>([])
  const [showEmptyPrintFields, setShowEmptyPrintFields] = useState<boolean>(false)
  const [removedFiles, setRemovedFiles] = useState<Record<string, WorkflowFileEntry[]>>({})
  const dateLocale = locale === 'hu' ? 'hu-HU' : 'en-US'
  // The fresh form has to be seen before deciding again.
  const closeDecisionDialogs = useCallback((): void => {
    setIsRejectModalOpen(false)
    setIsCloseApproveModalOpen(false)
    setIsForwardTargetModalOpen(false)
  }, [])

  const {
    template,
    activeVersion,
    formData,
    setFormData,
    hasUnsavedChanges,
    editConflicts,
    resolvedInstanceId,
    currentStepIndex,
    isCurrentStepLast,
    isLoading,
    isNoAccess,
    noAccessReason,
    availableRejectTargets,
    forwardTransitionTargets,
    defaultForwardTargetIndex,
    shouldPromptForForwardTarget,
    schemaForRender,
    uiSchemaForRender,
    changedSinceSeen,
    showChangedHighlights,
    setShowChangedHighlights,
    isSaving,
    isTransitioning,
    showStartButton,
    showAcceptRejectButtons,
    showSaveButton,
    approvalStatus,
    onSave,
    onStart,
    onAccept,
    onApproveToState,
    onReject,
    onCloseAndApprove,
    historyTimelineItems,
    sidebarDetails,
    printContext,
  } = useFormViewerPageHook({
    id,
    instanceId,
    currentUser,
    addToast,
    t,
    locale: dateLocale,
    onConcurrentModification: closeDecisionDialogs,
  })
  const rejectCommentRef = useRef<HTMLTextAreaElement>(null)
  const editConflictsRef = useRef<HTMLDivElement>(null)
  const hasEditConflicts = editConflicts.overlapping.length + editConflicts.dropped.length > 0
  useEffect(() => {
    // The notice is above the form, the user may be far below it.
    if (hasEditConflicts) editConflictsRef.current?.scrollIntoView?.({ block: 'center' })
  }, [editConflicts, hasEditConflicts])
  const formDataRef = useRef(formData)
  useEffect(() => {
    formDataRef.current = formData
  }, [formData])
  useEffect(() => {
    if (!hasUnsavedChanges) queueMicrotask(() => setRemovedFiles({}))
  }, [hasUnsavedChanges])
  const blocker = useUnsavedChangesGuard(hasUnsavedChanges)
  const selectedForwardTarget = forwardTransitionTargets.find((target) => target.index === forwardTargetIndex) ?? null
  const printableSections = useMemo(
    () => buildPrintableSections({
      schema: printContext.schema,
      uiSchema: printContext.uiSchema,
      formData: printContext.formData,
      generalSectionTitle: t('print.generalSection'),
    }),
    [printContext.formData, printContext.schema, printContext.uiSchema, t]
  )
  const defaultPrintFieldPaths = useMemo(
    () => getAllPrintableFieldPaths(printableSections),
    [printableSections]
  )
  const selectedPrintRenderSections = useMemo(
    () => buildPrintableRenderSections(
      printableSections,
      selectedPrintFieldPaths,
      showEmptyPrintFields,
      {
        yesLabel: t('common.yes'),
        noLabel: t('common.no'),
        emptyPlaceholder: t('print.emptyPlaceholder'),
      }
    ),
    [printableSections, selectedPrintFieldPaths, showEmptyPrintFields, t]
  )
  const renderedPrintFieldCount = useMemo(
    () => selectedPrintRenderSections.reduce((count, section) => count + section.fields.length, 0),
    [selectedPrintRenderSections]
  )
  const customFields = useMemo(
    () => ({
      [WORKFLOW_FILES_UI_FIELD]: WorkflowFilesField,
    }),
    []
  )
  const formContextValue = useMemo(
    () => ({
      instanceId: resolvedInstanceId,
      isBusy: isSaving || isTransitioning,
      onUploadFiles: async (fieldKey: string, files: File[]) => {
        if (!resolvedInstanceId) {
          return
        }

        try {
          const uploadedFiles = await uploadWorkflowFieldFiles(resolvedInstanceId, fieldKey, files)
          const currentEntries = normalizeFileEntries(getValueAtPath(formDataRef.current, fieldKey))
          const nextFormData = setValueAtPath(formDataRef.current, fieldKey, [...currentEntries, ...uploadedFiles])
          formDataRef.current = nextFormData
          setFormData(nextFormData)
          addToast('success', t('workflowFiles.uploadSuccess'))
        } catch (error) {
          addToast('error', error instanceof Error ? error.message : String(error))
          throw error
        }
      },
      onDeleteFile: async (fieldKey: string, fileId: string) => {
        if (!resolvedInstanceId) {
          return
        }

        const entries = normalizeFileEntries(getValueAtPath(formDataRef.current, fieldKey))
        const entry = entries.find((item) => item.fileId === fileId)
        if (!entry) return
        try {
          if (entry.staged) await deleteWorkflowFieldFile(resolvedInstanceId, fieldKey, fileId)
          else setRemovedFiles((current) => ({ ...current, [fieldKey]: [...(current[fieldKey] ?? []), entry] }))
          const nextFormData = setValueAtPath(formDataRef.current, fieldKey, entries.filter((item) => item.fileId !== fileId))
          formDataRef.current = nextFormData
          setFormData(nextFormData)
          addToast('success', entry.staged ? t('workflowFiles.deleteSuccess') : t('workflowFiles.removalQueued'))
        } catch (error) {
          addToast('error', error instanceof Error ? error.message : String(error))
          throw error
        }
      },
      onRestoreFile: (fieldKey: string, fileId: string) => {
        const entry = removedFiles[fieldKey]?.find((item) => item.fileId === fileId)
        if (!entry) return
        const currentEntries = normalizeFileEntries(getValueAtPath(formDataRef.current, fieldKey))
        const nextFormData = setValueAtPath(formDataRef.current, fieldKey, [...currentEntries, entry])
        formDataRef.current = nextFormData
        setFormData(nextFormData)
        setRemovedFiles((current) => ({
          ...current,
          [fieldKey]: (current[fieldKey] ?? []).filter((item) => item.fileId !== fileId),
        }))
      },
      removedFiles,
    }),
    [addToast, isSaving, isTransitioning, removedFiles, resolvedInstanceId, setFormData, t]
  )

  const discardAndLeave = async (): Promise<void> => {
    if (resolvedInstanceId) {
      await Promise.allSettled(
        collectStagedFiles(formDataRef.current).map(({ fieldPath, file }) =>
          deleteWorkflowFieldFile(resolvedInstanceId, fieldPath, file.fileId)
        ),
      )
    }
    blocker.proceed?.()
  }

  if (!context) {
    return <div className="alert alert-danger">{t('errors.contextNotAvailable')}</div>
  }

  if (isLoading) {
    return <p className="text-muted py-3" role="status">{t('common.loading')}</p>
  }

  if (isNoAccess) {
    return (
      <FormAccessDeniedState
        title={t('formViewer.accessDeniedTitle')}
        description={t(
          noAccessReason === 'no_visible_fields'
            ? 'formViewer.accessDeniedNoVisibleFieldsDescription'
            : 'formViewer.accessDeniedDescription'
        )}
        backLabel={t('formViewer.backToTasks')}
        backHref={paths.tasks()}
      />
    )
  }

  if (!template || !activeVersion) {
    return (
      <div className="alert alert-warning">
        {t('formViewer.missingTemplate')} <Link to={paths.templates()}>{t('formViewer.backToTemplates')}</Link>.
      </div>
    )
  }

  const openPrintDialog = (): void => {
    setSelectedPrintFieldPaths((previousValue) => {
      const normalizedSelection = previousValue.filter((path) => defaultPrintFieldPaths.includes(path))
      return normalizedSelection.length > 0 ? normalizedSelection : defaultPrintFieldPaths
    })
    setIsPrintDialogOpen(true)
  }

  const openPrintPreview = (autoExportPdf: boolean): void => {
    if (!resolvedInstanceId) {
      return
    }

    const normalizedSelectedPaths = selectedPrintFieldPaths.filter((path) => defaultPrintFieldPaths.includes(path))
    if (normalizedSelectedPaths.length === 0) {
      return
    }

    setSelectedPrintFieldPaths(normalizedSelectedPaths)
    setPrintPreviewAutoExportPdf(autoExportPdf)
    setIsPrintDialogOpen(false)
    setIsPrintPreviewOpen(true)
  }

  const returnToPrintSetup = (): void => {
    setPrintPreviewAutoExportPdf(false)
    setIsPrintPreviewOpen(false)
    setIsPrintDialogOpen(true)
  }

  // The form schema usually repeats the name and the description of the template.
  const pageUiSchema = {
    ...uiSchemaForRender,
    ...(schemaForRender.title === template.title ? { 'ui:title': '' } : {}),
    ...(schemaForRender.description === template.description ? { 'ui:description': '' } : {}),
  }
  const isBusy = isSaving || isTransitioning
  const hasMainAction = showStartButton || showAcceptRejectButtons
  const approvalRoleOptions = approvalStatus.myPendingRoles.map((roleName) => ({
    value: roleName,
    label: t('formViewer.approveAsRole', { role: approvalStatus.roleDisplayName(roleName) }),
  }))
  const chosenApprovalRole = approvalStatus.myPendingRoles.length > 1
    ? (approvalRoleChoice || approvalStatus.myPendingRoles[0])
    : undefined

  const handleApprove = (roleName?: string): void => {
    if (roleName) {
      setApprovalRoleChoice(roleName)
    }
    if (shouldPromptForForwardTarget) {
      setForwardTargetIndex(defaultForwardTargetIndex ?? 0)
      setIsForwardTargetModalOpen(true)
      return
    }
    if (isCurrentStepLast) {
      setIsCloseApproveModalOpen(true)
      return
    }
    void onAccept(roleName)
  }

  const approvalRoleSelect = approvalStatus.myPendingRoles.length > 1 && (
    <AppSelect
      className="mb-3"
      ariaLabel={t('formViewer.approve')}
      value={chosenApprovalRole ?? ''}
      onChange={setApprovalRoleChoice}
      options={approvalRoleOptions}
    />
  )

  return (
    <div className="app-page--form app-flow">
      <header className="mb-4">
        <h1 className="h3 mb-1">{template.title}</h1>
        {template.description && <p className="text-muted mb-0">{template.description}</p>}
      </header>

      <div className="form-viewer">
        <div className="form-viewer__form">
          {changedSinceSeen.fields.length > 0 && (
            <div className="d-flex flex-wrap align-items-center column-gap-4 mb-3">
              <span>{t('formViewer.changedFieldCount', { count: changedSinceSeen.fields.length })}</span>
              <button
                type="button"
                className="btn btn-link btn-sm"
                onClick={() => setShowChangedHighlights(!showChangedHighlights)}
                aria-pressed={showChangedHighlights}
              >
                {showChangedHighlights ? t('formViewer.hideChangedHighlights') : t('formViewer.showChangedHighlights')}
              </button>
            </div>
          )}

          {hasEditConflicts && (
            <div ref={editConflictsRef} className="alert alert-warning" role="alert">
              {([
                ['formViewer.overlappingEdits', editConflicts.overlapping],
                ['formViewer.droppedEdits', editConflicts.dropped],
              ] as const).filter(([, fields]) => fields.length > 0).map(([titleKey, fields]) => (
                <div key={titleKey}>
                  {t(titleKey)}
                  <ul className="mb-0">
                    {fields.map((field) => (
                      <li key={field.label} className="text-break">{field.label}: {field.value}</li>
                    ))}
                  </ul>
                </div>
              ))}
            </div>
          )}

          <Form
            schema={schemaForRender}
            uiSchema={pageUiSchema}
            formData={formData}
            validator={validator}
            fields={customFields}
            templates={FORM_LIST_TEMPLATES}
            formContext={formContextValue}
            readonly={false}
            onChange={({ formData: nextFormData }, changedFieldId) => {
              if (!changedFieldId) return
              const normalizedFormData = nextFormData as Record<string, unknown>
              formDataRef.current = normalizedFormData
              setFormData(normalizedFormData)
            }}
          >
            {resolvedInstanceId && approvalStatus.isParallel && (
              <div className="small text-muted mb-2">
                {approvalStatus.approvedRoleNames.length > 0 && (
                  <div>
                    {t('formViewer.approvedByRoles', {
                      roles: approvalStatus.approvedRoleNames.map(approvalStatus.roleDisplayName).join(', '),
                    })}
                  </div>
                )}
                {approvalStatus.pendingRoleNames.length > 0 && (
                  <div>
                    {t('formViewer.waitingForApproval', {
                      roles: approvalStatus.pendingRoleNames.map(approvalStatus.roleDisplayName).join(', '),
                    })}
                  </div>
                )}
              </div>
            )}

            <div className="app-action-bar">
              <Link to={paths.tasks()} className="btn btn-link btn-sm">{t('formViewer.backToTasks')}</Link>
              <span className="app-action-bar__status" role="status">
                {hasUnsavedChanges ? t('formViewer.unsavedMessage') : ''}
              </span>
              {printContext.isInstanceClosed && printableSections.length > 0 && (
                <button type="button" onClick={openPrintDialog} className="btn btn-outline-primary">
                  {t('print.openDialogAction')}
                </button>
              )}
              {showSaveButton && (
                <button
                  type="button"
                  onClick={() => void onSave()}
                  className={`btn ${hasMainAction ? 'btn-outline-secondary' : 'btn-primary'}`}
                  disabled={isBusy || !hasUnsavedChanges}
                >
                  {isSaving ? t('formViewer.saving') : t('formViewer.save')}
                </button>
              )}
              {showAcceptRejectButtons && (
                <button
                  type="button"
                  onClick={() => {
                    setRejectTargetIndex(availableRejectTargets.at(-1)?.index ?? 0)
                    setIsRejectModalOpen(true)
                  }}
                  className="btn btn-outline-danger"
                  disabled={isBusy || availableRejectTargets.length === 0}
                >
                  {t('formViewer.reject')}
                </button>
              )}
              {showStartButton && (
                <button type="button" onClick={() => void onStart()} className="btn btn-primary" disabled={isBusy}>
                  {isTransitioning ? t('formViewer.starting') : t('formViewer.start')}
                </button>
              )}
              {showAcceptRejectButtons && (approvalStatus.myPendingRoles.length > 1
                ? approvalRoleOptions
                : [{ value: '', label: t(isCurrentStepLast ? 'formViewer.closeAndApproveTitle' : 'formViewer.accept') }]
              ).map((option) => (
                <button
                  key={option.value}
                  type="button"
                  onClick={() => handleApprove(option.value || undefined)}
                  className="btn btn-primary"
                  disabled={isBusy}
                >
                  {isTransitioning
                    ? t(isCurrentStepLast ? 'formViewer.closing' : 'formViewer.accepting')
                    : option.label}
                </button>
              ))}
            </div>
          </Form>
        </div>

        <aside className="form-viewer__aside">
          <FormViewerSidebar
            details={sidebarDetails}
            currentStepIndex={resolvedInstanceId ? currentStepIndex : null}
            roleDisplayName={approvalStatus.roleDisplayName}
          />
          {resolvedInstanceId && (
            <InstanceCommentThread instanceId={resolvedInstanceId} isClosed={sidebarDetails.isClosed} />
          )}
        </aside>

        {resolvedInstanceId && (
          <InstanceHistoryTimeline items={historyTimelineItems} />
        )}
      </div>

      {isRejectModalOpen && (
        <ActionDialog
          title={t('formViewer.reject')}
          confirmLabel={isTransitioning ? t('formViewer.rejecting') : t('formViewer.reject')}
          confirmVariant="danger"
          isWide
          isBusy={isTransitioning}
          confirmDisabled={availableRejectTargets.length === 0}
          initialFocusRef={rejectCommentRef}
          onClose={() => {
            setIsRejectModalOpen(false)
            setRejectComment('')
          }}
          onConfirm={() => {
            void onReject(rejectTargetIndex, rejectComment).then((isSuccessful) => {
              if (isSuccessful) {
                setIsRejectModalOpen(false)
                setRejectComment('')
              }
            })
          }}
        >
          <label htmlFor="reject-target" className="form-label">{t('formViewer.rejectTargetState')}</label>
          <AppSelect
            id="reject-target"
            className="mb-3"
            value={String(rejectTargetIndex)}
            onChange={(nextValue) => setRejectTargetIndex(Number(nextValue))}
            options={availableRejectTargets.map((state) => ({ value: String(state.index), label: state.name }))}
          />
          <label htmlFor="reject-comment" className="form-label">{t('formViewer.rejectCommentOptional')}</label>
          <textarea
            ref={rejectCommentRef}
            id="reject-comment"
            className="form-control"
            rows={4}
            value={rejectComment}
            onChange={(event) => setRejectComment(event.target.value)}
            placeholder={t('formViewer.rejectPlaceholder')}
          />
        </ActionDialog>
      )}

      {isCloseApproveModalOpen && (
        <ActionDialog
          title={t('formViewer.closeAndApproveTitle')}
          confirmLabel={isTransitioning ? t('formViewer.closing') : t('formViewer.closeAndApproveTitle')}
          isBusy={isTransitioning}
          onClose={() => setIsCloseApproveModalOpen(false)}
          onConfirm={() => {
            void onCloseAndApprove(chosenApprovalRole).then((isSuccessful) => {
              if (isSuccessful) {
                setIsCloseApproveModalOpen(false)
                setApprovalRoleChoice('')
              }
            })
          }}
        >
          {approvalRoleSelect}
          <p className="mb-0">{t('formViewer.closeAndApproveConfirm')}</p>
        </ActionDialog>
      )}

      {isForwardTargetModalOpen && (
        <ActionDialog
          title={t('formViewer.forwardTargetTitle')}
          confirmLabel={isTransitioning ? t('formViewer.accepting') : t('formViewer.forwardTargetSubmit')}
          isWide
          isBusy={isTransitioning}
          confirmDisabled={forwardTransitionTargets.length === 0}
          onClose={() => setIsForwardTargetModalOpen(false)}
          onConfirm={() => {
            void onApproveToState(forwardTargetIndex, chosenApprovalRole).then((isSuccessful) => {
              if (isSuccessful) {
                setIsForwardTargetModalOpen(false)
                setApprovalRoleChoice('')
              }
            })
          }}
        >
          {approvalRoleSelect}
          <label htmlFor="forward-target" className="form-label">{t('formViewer.forwardTargetState')}</label>
          <AppSelect
            id="forward-target"
            className="mb-3"
            value={String(forwardTargetIndex)}
            onChange={(nextValue) => setForwardTargetIndex(Number(nextValue))}
            options={forwardTransitionTargets.map((target) => ({ value: String(target.index), label: target.name }))}
          />
          <div id="forward-recipients" className="form-label">{t('formViewer.forwardTargetRecipient')}</div>
          <ul className="list-unstyled d-grid gap-2 mb-0" aria-labelledby="forward-recipients">
            {selectedForwardTarget?.recipients.map((recipient) => (
              <li key={recipient.roleNames.join()} className="text-break">
                <div>
                  {recipient.roleNames.map(approvalStatus.roleDisplayName).join(', ')}
                  {recipient.sourceLabel && <small className="text-muted"> · {recipient.sourceLabel}</small>}
                </div>
                <small className="text-muted">{recipient.actorNames.join(', ')}</small>
              </li>
            ))}
          </ul>
        </ActionDialog>
      )}

      {isPrintDialogOpen && (
        <FormPrintDialog
          sections={printableSections}
          selectedFieldPaths={selectedPrintFieldPaths}
          showEmptyFields={showEmptyPrintFields}
          onClose={() => setIsPrintDialogOpen(false)}
          onSelectedFieldPathsChange={setSelectedPrintFieldPaths}
          onShowEmptyFieldsChange={setShowEmptyPrintFields}
          onResetDefaults={() => {
            setSelectedPrintFieldPaths(defaultPrintFieldPaths)
            setShowEmptyPrintFields(false)
          }}
          onOpenPreview={openPrintPreview}
        />
      )}

      {isPrintPreviewOpen && (
        <FormPrintPreviewModal
          title={printContext.templateTitle || template.title}
          instanceId={printContext.instanceId}
          closedAtValue={printContext.closedAt}
          createdByValue={printContext.createdByEmail || printContext.createdByLabel || t('print.notAvailable')}
          renderSections={selectedPrintRenderSections}
          renderedFieldCount={renderedPrintFieldCount}
          autoExportPdf={printPreviewAutoExportPdf}
          onBack={returnToPrintSetup}
          onClose={() => {
            setIsPrintPreviewOpen(false)
            setPrintPreviewAutoExportPdf(false)
          }}
        />
      )}

      {blocker.state === 'blocked' && (
        <ActionDialog
          role="alertdialog"
          title={t('formViewer.leaveUnsavedTitle')}
          confirmLabel={t('formViewer.discardAndLeave')}
          confirmVariant="danger"
          cancelLabel={t('formViewer.keepEditing')}
          onClose={() => blocker.reset?.()}
          onConfirm={() => void discardAndLeave()}
        >
          <p className="mb-0">{t('formViewer.leaveUnsavedMessage')}</p>
        </ActionDialog>
      )}
    </div>
  )
}

export default FormViewer
