import { FC } from 'react'
import { useI18n } from '../i18n/useI18n'
import type { ReactNode } from 'react'
import type { HistoryTimelineItem, HistoryTimelineValue } from '../utils/instanceHistoryTimelineModel'
import StatusBadge from './StatusBadge'
import './InstanceHistoryTimeline.css'

interface InstanceHistoryTimelineProps {
  items: HistoryTimelineItem[]
}

const InstanceHistoryTimeline: FC<InstanceHistoryTimelineProps> = ({ items }) => {
  const { t } = useI18n()
  const renderValue = (value: HistoryTimelineValue, key: string): ReactNode => {
    if (value.kind === 'scalar') return <span>{value.text}</span>
    if (value.kind === 'chips') {
      return <div className="instance-history__chips">{value.values.map((item, index) => <span key={`${key}-${index}`} className="instance-history__chip">{item}</span>)}</div>
    }
    if (value.kind === 'files') {
      return <div className="d-flex flex-column gap-1">
        {value.added.map((file) => <span key={`${key}-add-${file}`} className="app-tone-text app-tone--success">+ {t('instanceHistory.fileUploaded', { filenames: file })}</span>)}
        {value.removed.map((file) => <span key={`${key}-remove-${file}`} className="app-tone-text app-tone--danger">− {t('instanceHistory.fileRemoved', { filenames: file })}</span>)}
      </div>
    }
    if (value.kind === 'object') {
      return <div className="instance-history__nested">{value.fields.map((field) => (
        <div key={field.key} className="instance-history__nested-row">
          <span className="instance-history__nested-label">{field.label}</span>
          {renderValue(field.value, field.key)}
        </div>
      ))}</div>
    }
    return <div className="instance-history__list">{value.items.map((item, index) => (
      <div key={`${key}-${index}`} className="instance-history__list-item">
        <div className="instance-history__list-title">{t('instanceHistory.listItem', { index: index + 1 })}</div>
        {renderValue(item, `${key}-${index}`)}
      </div>
    ))}</div>
  }

  return (
    <section className="form-viewer__history" aria-labelledby="instance-history-title">
      <h2 id="instance-history-title" className="h5 mb-2">{t('instanceHistory.title')}</h2>
      {items.length === 0 ? (
        <p className="text-muted mb-0">{t('instanceHistory.noHistoryEntries')}</p>
      ) : (
        <ol className="list-unstyled mb-0">
          {items.map((item) => (
            <li key={item.id} className={`instance-history__item app-tone--${item.event?.tone ?? 'neutral'}`}>
              <div className="instance-history__heading">
                {item.event && <StatusBadge tone={item.event.tone}>{item.event.label}</StatusBadge>}
                {item.jumpEvent && <StatusBadge tone={item.jumpEvent.tone}>{item.jumpEvent.label}</StatusBadge>}
                <span className="instance-history__state">
                  {item.hasStatusChange ? (
                    <>
                      <span className="text-muted">{item.statusFromLabel} →</span>{' '}
                      <span className="fw-semibold">{item.statusToLabel}</span>
                    </>
                  ) : (
                    <span className="text-muted">{item.statusFromLabel}</span>
                  )}
                </span>
                <small className="text-muted">{item.timestampLabel}</small>
              </div>
              <small className="d-block text-muted">{item.userLabel}</small>
              {item.assignmentLabel && (
                <small className="d-block text-muted">{t('instanceHistory.assignmentTarget')}: {item.assignmentLabel}</small>
              )}
              {item.comment && (
                <div className="instance-history__comment">
                  <span className="text-muted">{t('instanceHistory.comment')}:</span> {item.comment}
                </div>
              )}
              {item.changedFields.length > 0 && (
                <details className="mt-1">
                  <summary className="small app-details-summary">
                    {t('instanceHistory.fieldCount', { count: item.changedFields.length })}
                  </summary>
                  <dl className="instance-history__fields">
                    {item.changedFields.map((field) => (
                      <div key={field.key} className="instance-history__field-row">
                        <dt>{field.label}</dt>
                        <dd>{renderValue(field.value, field.key)}</dd>
                      </div>
                    ))}
                  </dl>
                </details>
              )}
            </li>
          ))}
        </ol>
      )}
    </section>
  )
}

export default InstanceHistoryTimeline
