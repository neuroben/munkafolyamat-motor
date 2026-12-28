import { useEffect, type FC } from 'react'
import { isRouteErrorResponse, Link, useRouteError } from 'react-router'
import { useI18n } from '../i18n/useI18n'
import NotFound from '../pages/NotFound'
import { isChunkLoadError, reloadOnceForChunkError } from './chunkReload'
import { paths } from './paths'

/**
 * Route `errorElement`. Replaces React Router's developer error page with a
 * translated screen and handles three cases:
 * - 404 responses (e.g. an invalid legacy URL) -> NotFound page
 * - stale lazy chunk after a deploy -> one automatic reload, then a
 *   "new version available" screen with a reload button
 * - anything else -> generic error with reload / back-home actions
 */
const RouteErrorBoundary: FC = () => {
  const error = useRouteError()
  const { t } = useI18n()
  const isNotFound = isRouteErrorResponse(error) && error.status === 404
  const isStaleChunk = isChunkLoadError(error)

  useEffect(() => {
    if (isStaleChunk) {
      reloadOnceForChunkError()
    }
  }, [isStaleChunk])

  useEffect(() => {
    const appName = t('common.appName')
    document.title = `${t(isNotFound ? 'routeTitles.notFound' : 'routeTitles.error')} · ${appName}`
  }, [isNotFound, t])

  if (isNotFound) {
    return <NotFound />
  }

  const technicalDetails =
    error instanceof Error
      ? error.stack ?? error.message
      : isRouteErrorResponse(error)
        ? `${error.status} ${error.statusText}`
        : String(error)

  return (
    <div className="card" role="alert">
      <div className="card-body">
        <h1 className="h4">{t(isStaleChunk ? 'routeError.updateTitle' : 'routeError.title')}</h1>
        <p className="text-muted mb-3">{t(isStaleChunk ? 'routeError.updateDescription' : 'routeError.description')}</p>
        <div className="d-flex flex-wrap gap-2">
          <button type="button" className="btn btn-primary" onClick={() => window.location.reload()}>
            {t('routeError.reload')}
          </button>
          <Link to={paths.templates()} className="btn btn-outline-secondary">
            {t('routeError.backHome')}
          </Link>
        </div>
        {import.meta.env.DEV && (
          <details className="mt-3">
            <summary>{t('routeError.details')}</summary>
            <pre className="small mb-0 mt-2">{technicalDetails}</pre>
          </details>
        )}
      </div>
    </div>
  )
}

export default RouteErrorBoundary
