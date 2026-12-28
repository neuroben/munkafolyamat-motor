import { FC, useCallback, useEffect, useRef, useState } from 'react'
import { useToast } from '../context/ToastContext'
import { useI18n } from '../i18n/useI18n'
import type { PrintableRenderSection } from '../types'
import { buildPrintableDocumentFileName, exportPrintableElementToPdf } from '../utils/formPrintUtils'
import FormPrintDocument from './FormPrintDocument'

interface FormPrintPreviewModalProps {
  title: string
  instanceId: string | null
  closedAtValue: string
  createdByValue: string
  renderSections: PrintableRenderSection[]
  renderedFieldCount: number
  autoExportPdf: boolean
  onBack: () => void
  onClose: () => void
}

const formatMetadataDate = (value: string, locale: string, fallback: string): string => {
  if (!value) {
    return fallback
  }

  const date = new Date(value)
  if (Number.isNaN(date.getTime())) {
    return value
  }

  return date.toLocaleString(locale, {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  })
}

const FormPrintPreviewModal: FC<FormPrintPreviewModalProps> = ({
  title,
  instanceId,
  closedAtValue,
  createdByValue,
  renderSections,
  renderedFieldCount,
  autoExportPdf,
  onBack,
  onClose,
}) => {
  const { addToast } = useToast()
  const { locale, t } = useI18n()
  const documentRef = useRef<HTMLElement | null>(null)
  const autoExportRef = useRef<boolean>(false)
  const [isExportingPdf, setIsExportingPdf] = useState<boolean>(false)
  const dateLocale = locale === 'hu' ? 'hu-HU' : 'en-US'
  const closedAtLabel = formatMetadataDate(closedAtValue, dateLocale, t('print.notAvailable'))

  useEffect(() => {
    document.body.classList.add('app-modal-open')

    const handleKeyDown = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') {
        onClose()
      }
    }

    window.addEventListener('keydown', handleKeyDown)

    return () => {
      document.body.classList.remove('app-modal-open')
      window.removeEventListener('keydown', handleKeyDown)
    }
  }, [onClose])

  const handleExportPdf = useCallback(async (): Promise<void> => {
    if (!documentRef.current || isExportingPdf) {
      return
    }

    setIsExportingPdf(true)

    try {
      const fileName = buildPrintableDocumentFileName(title || 'form-export', instanceId)
      await exportPrintableElementToPdf(documentRef.current, fileName)
    } catch (error) {
      addToast(
        'error',
        t('print.exportError', {
          message: error instanceof Error ? error.message : String(error),
        })
      )
    } finally {
      setIsExportingPdf(false)
    }
  }, [addToast, instanceId, isExportingPdf, t, title])

  useEffect(() => {
    if (!autoExportPdf || autoExportRef.current || renderSections.length === 0) {
      return
    }

    autoExportRef.current = true
    const timerId = window.setTimeout(() => {
      void handleExportPdf()
    }, 250)

    return () => {
      window.clearTimeout(timerId)
    }
  }, [autoExportPdf, handleExportPdf, renderSections.length])

  return (
    <div className="app-print-preview-modal" role="dialog" aria-modal="true" aria-labelledby="print-preview-modal-title">
      <div className="app-print-preview-modal__backdrop" onClick={onClose} />
      <div className="app-print-preview-modal__sheet">
        <div className="app-print-preview-modal__toolbar">
          <div className="app-print-preview-modal__toolbar-copy">
            <h5 id="print-preview-modal-title">{t('print.previewTitle')}</h5>
            <span className="text-muted">
              {t('print.selectedFields')}: {renderedFieldCount}
            </span>
          </div>
          <div className="d-flex flex-wrap gap-2">
            <button type="button" className="btn btn-outline-secondary" onClick={onBack}>
              {t('print.backToSetup')}
            </button>
            <button type="button" className="btn btn-secondary" onClick={onClose}>
              {t('common.close')}
            </button>
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => {
                void handleExportPdf()
              }}
              disabled={isExportingPdf || renderSections.length === 0}
            >
              {t('print.printAction')}
            </button>
          </div>
        </div>

        <div className="app-print-preview-modal__body">
          <FormPrintDocument
            ref={documentRef}
            className={['app-print-document--embedded', isExportingPdf ? 'is-exporting-pdf' : ''].filter(Boolean).join(' ')}
            title={title}
            instanceId={instanceId}
            instanceIdLabel={t('print.instanceId')}
            closedAtLabel={t('print.closedAt')}
            closedAtValue={closedAtLabel}
            createdByLabel={t('formViewer.createdBy')}
            createdByValue={createdByValue}
            notAvailableLabel={t('print.notAvailable')}
            emptyMessage={t('print.noPrintableFields')}
            renderSections={renderSections}
          />
        </div>
      </div>
    </div>
  )
}

export default FormPrintPreviewModal
