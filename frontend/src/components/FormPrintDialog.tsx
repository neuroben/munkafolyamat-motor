import { FC, useDeferredValue, useMemo, useRef, useState } from 'react'
import { useModalDialog } from '../hooks/useModalDialog'
import { useI18n } from '../i18n/useI18n'
import type { PrintableFieldSection } from '../types'
import {
  buildPrintableFieldSummary,
  filterPrintableSections,
  getAllPrintableFieldPaths,
  sanitizeSelectedFieldPaths,
} from '../utils/formPrintUtils'

interface FormPrintDialogProps {
  sections: PrintableFieldSection[]
  selectedFieldPaths: string[]
  showEmptyFields: boolean
  onClose: () => void
  onSelectedFieldPathsChange: (next: string[]) => void
  onShowEmptyFieldsChange: (next: boolean) => void
  onResetDefaults: () => void
  onOpenPreview: (autoExportPdf: boolean) => void
}

const FormPrintDialog: FC<FormPrintDialogProps> = ({
  sections,
  selectedFieldPaths,
  showEmptyFields,
  onClose,
  onSelectedFieldPathsChange,
  onShowEmptyFieldsChange,
  onResetDefaults,
  onOpenPreview,
}) => {
  const { t } = useI18n()
  const [searchQuery, setSearchQuery] = useState<string>('')
  const deferredSearchQuery = useDeferredValue(searchQuery)

  const allFieldPaths = useMemo(
    () => getAllPrintableFieldPaths(sections),
    [sections]
  )
  const sanitizedSelectedFieldPaths = useMemo(
    () => sanitizeSelectedFieldPaths(sections, selectedFieldPaths),
    [sections, selectedFieldPaths]
  )
  const selectedPathSet = useMemo(
    () => new Set(sanitizedSelectedFieldPaths),
    [sanitizedSelectedFieldPaths]
  )
  const filteredSections = useMemo(
    () => filterPrintableSections(sections, deferredSearchQuery),
    [sections, deferredSearchQuery]
  )
  const summary = useMemo(
    () => buildPrintableFieldSummary(sections, sanitizedSelectedFieldPaths, showEmptyFields),
    [sections, sanitizedSelectedFieldPaths, showEmptyFields]
  )

  const searchRef = useRef<HTMLInputElement>(null)
  const { dialogRef, onKeyDown } = useModalDialog(onClose, searchRef)

  const hasSelection = sanitizedSelectedFieldPaths.length > 0

  const toggleField = (path: string): void => {
    if (selectedPathSet.has(path)) {
      onSelectedFieldPathsChange(sanitizedSelectedFieldPaths.filter((selectedPath) => selectedPath !== path))
      return
    }

    onSelectedFieldPathsChange(
      sanitizeSelectedFieldPaths(sections, [...sanitizedSelectedFieldPaths, path])
    )
  }

  return (
    <>
      <div
        ref={dialogRef}
        className="modal d-block app-print-dialog-shell"
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-labelledby="print-dialog-title"
        onKeyDown={onKeyDown}
      >
        <div className="modal-dialog modal-xl modal-dialog-centered modal-dialog-scrollable app-print-dialog__dialog">
          <div className="modal-content app-flow app-print-dialog">
            <div className="modal-header">
              <div>
                <h2 id="print-dialog-title" className="modal-title h5 mb-1">{t('print.dialogTitle')}</h2>
                <small className="text-muted">{t('print.dialogHelp')}</small>
              </div>
              <button
                type="button"
                className="btn-close"
                aria-label={t('common.close')}
                onClick={onClose}
              />
            </div>

            <div className="modal-body">
              <div className="row g-4">
                <div className="col-12 col-xl-7">
                  <div className="app-print-dialog__panel h-100">
                    <div className="d-flex flex-wrap gap-2 justify-content-between align-items-center mb-3">
                      <label htmlFor="print-field-search" className="form-label mb-0 fw-semibold">
                        {t('print.fieldListTitle')}
                      </label>
                      <div className="d-flex flex-wrap gap-2">
                        <button
                          type="button"
                          className="btn btn-sm btn-outline-secondary"
                          onClick={() => onSelectedFieldPathsChange(allFieldPaths)}
                        >
                          {t('print.selectAll')}
                        </button>
                        <button
                          type="button"
                          className="btn btn-sm btn-outline-secondary"
                          onClick={() => onSelectedFieldPathsChange([])}
                        >
                          {t('print.clearSelection')}
                        </button>
                        <button
                          type="button"
                          className="btn btn-sm btn-outline-secondary"
                          onClick={onResetDefaults}
                        >
                          {t('print.resetDefaults')}
                        </button>
                      </div>
                    </div>

                    <input
                      ref={searchRef}
                      id="print-field-search"
                      type="search"
                      className="form-control mb-3"
                      value={searchQuery}
                      onChange={(event) => setSearchQuery(event.target.value)}
                      placeholder={t('print.searchPlaceholder')}
                    />

                    <div className="form-check form-switch mb-3">
                      <input
                        id="print-show-empty"
                        type="checkbox"
                        className="form-check-input"
                        checked={showEmptyFields}
                        onChange={(event) => onShowEmptyFieldsChange(event.target.checked)}
                      />
                      <label htmlFor="print-show-empty" className="form-check-label">
                        {t('print.showEmptyFields')}
                      </label>
                    </div>

                    <div className="app-print-dialog__field-list">
                      {sections.length === 0 ? (
                        <div className="text-muted">{t('print.noPrintableFields')}</div>
                      ) : filteredSections.length === 0 ? (
                        <div className="text-muted">{t('print.noSearchResults')}</div>
                      ) : (
                        filteredSections.map((section) => (
                          <section key={section.id} className="app-print-dialog__section">
                            {!section.isGeneral && (
                              <div className="app-print-dialog__section-header">
                                <strong>{section.title}</strong>
                                <small className="text-muted">
                                  {t('print.sectionFieldCount', { count: section.fields.length })}
                                </small>
                              </div>
                            )}
                            <div>
                              {section.fields.map((field) => {
                                const inputId = `print-field-${field.path.replace(/[^\w-]+/g, '-')}`

                                return (
                                  <label key={field.path} htmlFor={inputId} className="app-print-dialog__field-row">
                                    <input
                                      id={inputId}
                                      type="checkbox"
                                      className="form-check-input mt-1"
                                      checked={selectedPathSet.has(field.path)}
                                      onChange={() => toggleField(field.path)}
                                    />
                                    <span className="app-print-dialog__field-copy">
                                      <strong>{field.fullLabel}</strong>
                                      <small className="text-muted">
                                        {field.isArrayField ? t('print.fieldTypeArray') : field.path}
                                      </small>
                                    </span>
                                  </label>
                                )
                              })}
                            </div>
                          </section>
                        ))
                      )}
                    </div>
                  </div>
                </div>

                <div className="col-12 col-xl-5">
                  <div className="app-print-dialog__panel h-100">
                    <h3 className="h6 mb-2">{t('print.summaryTitle')}</h3>
                    <div>
                      <div className="app-print-dialog__summary-item">
                        <span>{t('print.selectedFields')}</span>
                        <strong>{summary.selectedFieldCount}</strong>
                      </div>
                      <div className="app-print-dialog__summary-item">
                        <span>{t('print.selectedSections')}</span>
                        <strong>{summary.selectedSectionCount}</strong>
                      </div>
                      <div className="app-print-dialog__summary-item">
                        <span>{t('print.hiddenEmptyFields')}</span>
                        <strong>{summary.hiddenEmptyFieldCount}</strong>
                      </div>
                    </div>

                    <div className="mt-4">
                      <strong>{t('print.previewNoteTitle')}</strong>
                      <p className="mb-0 text-muted">{t('print.previewNoteBody')}</p>
                    </div>

                    <div className="mt-3">
                      <strong>{t('print.layoutNoteTitle')}</strong>
                      <p className="mb-0 text-muted">{t('print.layoutNoteBody')}</p>
                    </div>
                  </div>
                </div>
              </div>
            </div>

            <div className="modal-footer">
              <button
                type="button"
                className="btn btn-outline-secondary"
                onClick={onClose}
              >
                {t('common.cancel')}
              </button>
              <button
                type="button"
                className="btn btn-outline-primary"
                onClick={() => onOpenPreview(false)}
                disabled={!hasSelection}
              >
                {t('print.previewAction')}
              </button>
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => onOpenPreview(true)}
                disabled={!hasSelection}
              >
                {t('print.printAction')}
              </button>
            </div>
          </div>
        </div>
      </div>
      <div className="modal-backdrop fade show"></div>
    </>
  )
}

export default FormPrintDialog
