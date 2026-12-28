import { FC, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react'
import { Link, useParams, useSearchParams } from 'react-router'
import { paths } from '../router/paths'
import FormAccessDeniedState from '../components/FormAccessDeniedState'
import FormPrintDocument from '../components/FormPrintDocument'
import { UserContext } from '../context/UserContext'
import { useToast } from '../context/ToastContext'
import { useFormViewerPageHook } from '../hooks/useFormViewerPageHook'
import { useI18n } from '../i18n/useI18n'
import {
  buildPrintableDocumentFileName,
  buildPrintableRenderSections,
  buildPrintableSections,
  exportPrintableElementToPdf,
  parseFormPrintQueryState,
  resolveSelectedFieldPaths,
} from '../utils/formPrintUtils'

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

const FormPrintPreview: FC = () => {
  const { instanceId } = useParams<{ instanceId?: string }>()
  const [searchParams] = useSearchParams()
  const context = useContext(UserContext)
  const currentUser = context?.currentUser ?? null
  const { addToast } = useToast()
  const { locale, t } = useI18n()
  const dateLocale = locale === 'hu' ? 'hu-HU' : 'en-US'
  const autoExportRef = useRef<boolean>(false)
  const documentRef = useRef<HTMLElement | null>(null)
  const [isExportingPdf, setIsExportingPdf] = useState<boolean>(false)

  const {
    template,
    activeVersion,
    isLoading,
    isNoAccess,
    noAccessReason,
    printContext,
  } = useFormViewerPageHook({
    instanceId,
    currentUser,
    addToast,
    t,
    locale: dateLocale,
    mode: 'print',
  })

  const queryState = useMemo(
    () => parseFormPrintQueryState(searchParams),
    [searchParams]
  )
  const printableSections = useMemo(
    () => buildPrintableSections({
      schema: printContext.schema,
      uiSchema: printContext.uiSchema,
      formData: printContext.formData,
      generalSectionTitle: t('print.generalSection'),
    }),
    [printContext.formData, printContext.schema, printContext.uiSchema, t]
  )
  const selectedFieldPaths = useMemo(
    () => resolveSelectedFieldPaths(printableSections, queryState.selectedFieldPaths),
    [printableSections, queryState.selectedFieldPaths]
  )
  const renderSections = useMemo(
    () => buildPrintableRenderSections(
      printableSections,
      selectedFieldPaths,
      queryState.showEmptyFields,
      {
        yesLabel: t('common.yes'),
        noLabel: t('common.no'),
        emptyPlaceholder: t('print.emptyPlaceholder'),
      }
    ),
    [printableSections, selectedFieldPaths, queryState.showEmptyFields, t]
  )
  const renderedFieldCount = useMemo(
    () => renderSections.reduce((count, section) => count + section.fields.length, 0),
    [renderSections]
  )

  const handleExportPdf = useCallback(async (): Promise<void> => {
    if (!documentRef.current || isExportingPdf) {
      return
    }

    setIsExportingPdf(true)

    try {
      const fileName = buildPrintableDocumentFileName(
        printContext.templateTitle || template?.title || 'form-export',
        printContext.instanceId
      )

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
  }, [addToast, isExportingPdf, printContext.instanceId, printContext.templateTitle, t, template])

  useEffect(() => {
    if (!queryState.autoExportPdf || autoExportRef.current) {
      return
    }

    if (!printContext.isInstanceClosed || renderSections.length === 0) {
      return
    }

    autoExportRef.current = true
    const timerId = window.setTimeout(() => {
      void handleExportPdf()
    }, 250)

    return () => {
      window.clearTimeout(timerId)
    }
  }, [handleExportPdf, printContext.isInstanceClosed, queryState.autoExportPdf, renderSections.length])

  if (!context) {
    return <div className="alert alert-danger m-4">{t('errors.contextNotAvailable')}</div>
  }

  if (isLoading) {
    return (
      <div className="app-print-preview__state">
        <div className="alert alert-info mb-0">{t('common.loading')}</div>
      </div>
    )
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
      <div className="app-print-preview__state">
        <div className="alert alert-warning mb-0">{t('formViewer.missingTemplate')}</div>
      </div>
    )
  }

  if (!printContext.isInstanceClosed) {
    return (
      <div className="app-print-preview__state">
        <div className="alert alert-warning mb-0">{t('print.closedOnlyMessage')}</div>
      </div>
    )
  }

  const closedAtLabel = formatMetadataDate(printContext.closedAt, dateLocale, t('print.notAvailable'))

  return (
    <div className="app-print-preview">
      <div className="app-print-preview__toolbar screen-only">
        <div className="app-print-preview__toolbar-info">
          <strong>{t('print.previewTitle')}</strong>
          <span className="text-muted">
            {t('print.selectedFields')}: {renderedFieldCount}
          </span>
        </div>
        <div className="d-flex flex-wrap gap-2">
          <Link to={instanceId ? paths.instanceView(instanceId) : paths.tasks()} className="btn btn-outline-secondary btn-sm">
            {t('print.backToForm')}
          </Link>
          <button
            type="button"
            className="btn btn-primary btn-sm"
            onClick={() => {
              void handleExportPdf()
            }}
            disabled={isExportingPdf}
          >
            {t('print.printAction')}
          </button>
        </div>
      </div>

      <FormPrintDocument
        ref={documentRef}
        className={isExportingPdf ? 'is-exporting-pdf' : undefined}
        title={printContext.templateTitle || template.title}
        instanceId={printContext.instanceId}
        instanceIdLabel={t('print.instanceId')}
        closedAtLabel={t('print.closedAt')}
        closedAtValue={closedAtLabel}
        createdByLabel={t('formViewer.createdBy')}
        createdByValue={printContext.createdByEmail || printContext.createdByLabel || t('print.notAvailable')}
        notAvailableLabel={t('print.notAvailable')}
        emptyMessage={t('print.noPrintableFields')}
        renderSections={renderSections}
      />
    </div>
  )
}

export default FormPrintPreview
