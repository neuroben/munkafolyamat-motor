import { FC, useContext, useEffect, useState } from 'react'
import { Link } from 'react-router'
import { paths } from '../router/paths'
import { getTemplates, invalidateTemplateListCache } from '../api/getTemplates'
import { USERS_BY_ID } from '../api/getUsers'
import { UserContext } from '../context/UserContext'
import InfoTooltip from '../components/InfoTooltip'
import { useI18n } from '../i18n/useI18n'
import { Template } from '../types'
import './TemplateList.css'

const TemplateList: FC = () => {
  const context = useContext(UserContext)
  const { locale, t } = useI18n()
  const [searchText, setSearchText] = useState('')
  const [request, setRequest] = useState({ page: 1, search: '' })
  const [result, setResult] = useState<{ request: typeof request | null; data: Template[]; total: number; error: boolean }>({ request: null, data: [], total: 0, error: false })
  const isLoading = result.request !== request
  const totalPages = Math.max(1, Math.ceil(result.total / 20))

  useEffect(() => {
    let cancelled = false
    getTemplates(request).then((response) => {
      if (cancelled) return
      const lastPage = Math.max(1, Math.ceil(response.total / 20))
      if (request.page > lastPage) {
        setRequest({ ...request, page: lastPage })
        return
      }
      setResult({ request, data: response.data, total: response.total, error: false })
    }).catch(() => {
      if (!cancelled) setResult({ request, data: [], total: 0, error: true })
    })
    return () => { cancelled = true }
  }, [request])

  if (!context) {
    return <div className="alert alert-danger">{t('errors.contextNotAvailable')}</div>
  }

  const dateLocale = locale === 'hu' ? 'hu-HU' : 'en-US'
  const canEditTemplates = context.capabilities.includes('templates:edit')

  return (
    <div className="app-page--list app-flow" aria-busy={isLoading}>
      <header className="d-flex flex-wrap align-items-center justify-content-between gap-3 mb-4">
        <h1 className="h3 mb-0">{t('templates.title')}</h1>
        {canEditTemplates && (
          <Link to={paths.templateNew()} className="btn btn-primary">
            {t('templates.createNew')}
          </Link>
        )}
      </header>

      <form
        className="template-list__search"
        role="search"
        aria-label={t('templates.searchLabel')}
        onSubmit={(event) => {
          event.preventDefault()
          setRequest({ page: 1, search: searchText.trim() })
        }}
      >
        <input
          type="search"
          className="form-control"
          aria-label={t('templates.searchLabel')}
          value={searchText}
          maxLength={200}
          placeholder={t('templates.searchPlaceholder')}
          onChange={(event) => setSearchText(event.target.value)}
        />
        <button type="submit" className="btn btn-outline-secondary">{t('templates.searchButton')}</button>
      </form>

      {isLoading ? (
        <p className="text-muted py-3" role="status">{t('common.loading')}</p>
      ) : result.error ? (
        <div className="alert alert-danger" role="alert">
          <p>{t('errors.failedToLoadData')}</p>
          <button
            type="button"
            className="btn btn-outline-secondary"
            onClick={() => {
              invalidateTemplateListCache()
              setRequest({ ...request })
            }}
          >
            {t('common.retry')}
          </button>
        </div>
      ) : result.data.length > 0 ? (
        <table className="table table-hover align-middle app-flow-table template-list__table">
          <thead>
            <tr>
              <th>{t('templates.titleColumn')}</th>
              {canEditTemplates && (
                <>
                  <th>{t('templates.createdByColumn')}</th>
                  <th>{t('templates.createdAtColumn')}</th>
                </>
              )}
              <th><span className="visually-hidden">{t('common.actions')}</span></th>
            </tr>
          </thead>
          <tbody>
            {result.data.map((template) => (
              <tr key={template.id}>
                <td>
                  <span className="template-list__name">
                    <Link to={paths.templateView(template.id)} title={t('templates.view')}>{template.title}</Link>
                    {template.description?.trim() && <InfoTooltip text={template.description} />}
                  </span>
                </td>
                {canEditTemplates && (
                  <>
                    <td className="template-list__meta">{USERS_BY_ID[template.user_created]?.name ?? template.user_created}</td>
                    <td className="template-list__meta">{new Date(template.date_created).toLocaleDateString(dateLocale)}</td>
                  </>
                )}
                <td>
                  <div className="template-list__actions">
                    {canEditTemplates && (
                      <Link
                        to={paths.templateEdit(template.id)}
                        className="btn btn-link btn-sm template-list__edit"
                        title={t('templates.edit')}
                        aria-label={`${t('templates.edit')}: ${template.title}`}
                      >
                        <svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                          <path d="M4 20l1-4.5L16.5 4a2.1 2.1 0 0 1 3 3L8 18.5 4 20ZM14.5 6l3 3" />
                        </svg>
                      </Link>
                    )}
                    <Link
                      to={paths.instanceStart(template.id)}
                      className="btn btn-outline-primary btn-sm"
                      aria-label={`${t('templates.startInstance')}: ${template.title}`}
                    >
                      {t('templates.startInstance')}
                    </Link>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : (
        <p className="text-muted py-3" role="status">
          {t(request.search ? 'templates.noMatches' : canEditTemplates ? 'templates.emptyWithCta' : 'templates.empty')}
        </p>
      )}

      {!isLoading && !result.error && totalPages > 1 && (
        <nav className="template-list__pagination" aria-label={t('templates.pagination')}>
          <button
            type="button"
            className="btn btn-outline-secondary btn-sm"
            disabled={request.page === 1}
            onClick={() => setRequest({ ...request, page: request.page - 1 })}
          >
            {t('common.previous')}
          </button>
          <span aria-live="polite">
            {t('templates.pageSummary', { page: request.page, pages: totalPages, total: result.total })}
          </span>
          <button
            type="button"
            className="btn btn-outline-secondary btn-sm"
            disabled={request.page >= totalPages}
            onClick={() => setRequest({ ...request, page: request.page + 1 })}
          >
            {t('common.next')}
          </button>
        </nav>
      )}
    </div>
  )
}

export default TemplateList
