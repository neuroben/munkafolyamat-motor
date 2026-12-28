import { FC, forwardRef } from 'react'
import type { PrintableArrayRenderModel, PrintableFieldRenderModel, PrintableRenderSection } from '../types'

interface FormPrintDocumentProps {
  title: string
  instanceId: string | null
  instanceIdLabel: string
  closedAtLabel: string
  closedAtValue: string
  createdByLabel: string
  createdByValue: string
  notAvailableLabel: string
  emptyMessage: string
  renderSections: PrintableRenderSection[]
  className?: string
}

const PrimitiveArray: FC<{ model: PrintableArrayRenderModel }> = ({ model }) => {
  if (model.mode === 'primitive-list') {
    return (
      <ul className="app-print-document__list app-print-document__list--compact">
        {model.primitiveRows.map((row, index) => (
          <li key={`${row}-${index}`}>{row}</li>
        ))}
      </ul>
    )
  }

  return (
    <div className="app-print-document__primitive-blocks">
      {model.primitiveRows.map((row, index) => (
        <div
          key={`${row}-${index}`}
          className={`app-print-document__primitive-block ${row.includes('\n') ? 'is-multiline' : ''}`}
        >
          {row}
        </div>
      ))}
    </div>
  )
}

const RecordArray: FC<{ model: PrintableArrayRenderModel }> = ({ model }) => {
  return (
    <div className="app-print-document__record-list">
      {model.records.map((row) => (
        <div key={row.id} className="app-print-document__record">
          <div className="app-print-document__record-grid">
            {row.entries.map((entry) => (
              <div
                key={entry.key}
                className={`app-print-document__record-entry ${entry.wide ? 'is-wide' : ''}`}
              >
                <strong className="app-print-document__record-entry-label">{entry.label}</strong>
                <span className={`app-print-document__record-entry-value ${entry.multiline ? 'is-multiline' : ''}`}>
                  {entry.value}
                </span>
              </div>
            ))}
          </div>
        </div>
      ))}
    </div>
  )
}

const FieldValue: FC<{ field: PrintableFieldRenderModel }> = ({ field }) => {
  const { arrayModel, displayValue } = field

  if (!arrayModel) {
    return <div className={`app-print-document__value ${field.multiline ? 'is-multiline' : ''}`}>{displayValue}</div>
  }

  if (arrayModel.mode === 'primitive-list' || arrayModel.mode === 'primitive-block-list') {
    return <PrimitiveArray model={arrayModel} />
  }

  return <RecordArray model={arrayModel} />
}

const FormPrintDocument = forwardRef<HTMLElement, FormPrintDocumentProps>(({
  title,
  instanceId,
  instanceIdLabel,
  closedAtLabel,
  closedAtValue,
  createdByLabel,
  createdByValue,
  notAvailableLabel,
  emptyMessage,
  renderSections,
  className,
}, ref) => {
  const articleClassName = ['app-print-document', className].filter(Boolean).join(' ')

  return (
    <article ref={ref} className={articleClassName}>
      <header className="app-print-document__header">
        <h1>{title}</h1>
        <dl className="app-print-document__meta-list">
          <dt className="app-print-document__meta-label">{instanceIdLabel}</dt>
          <dd className="app-print-document__meta-value app-print-document__meta-value--identifier">
            {instanceId ?? notAvailableLabel}
          </dd>
          <dt className="app-print-document__meta-label">{closedAtLabel}</dt>
          <dd className="app-print-document__meta-value">{closedAtValue}</dd>
          <dt className="app-print-document__meta-label">{createdByLabel}</dt>
          <dd className="app-print-document__meta-value app-print-document__meta-value--nowrap">
            {createdByValue || notAvailableLabel}
          </dd>
        </dl>
      </header>

      {renderSections.length === 0 ? (
        <div className="alert alert-light border mt-3">{emptyMessage}</div>
      ) : (
        renderSections.map((section) => (
          <section
            key={section.id}
            className={`app-print-document__section ${section.isGeneral ? 'is-general' : ''}`}
          >
            {!section.isGeneral && (
              <div className="app-print-document__section-header">
                <h2>{section.title}</h2>
              </div>
            )}
            <div className="app-print-document__section-body">
              {section.fields.map((field) => (
                <div
                  key={field.descriptor.path}
                  className={`app-print-document__field ${field.multiline || field.arrayModel ? 'is-block' : ''}`}
                >
                  <div className="app-print-document__label">{field.descriptor.fullLabel}</div>
                  <FieldValue field={field} />
                </div>
              ))}
            </div>
          </section>
        ))
      )}
    </article>
  )
})

FormPrintDocument.displayName = 'FormPrintDocument'

export default FormPrintDocument
