import { useEffect, type FC } from 'react'
import { useMatches } from 'react-router'
import { useI18n } from '../i18n/useI18n'

export interface RouteHandle {
  /** i18n key of the page title, e.g. `routeTitles.tasks`. */
  titleKey?: string
}

const getTitleKey = (handle: unknown): string | undefined =>
  typeof handle === 'object' && handle !== null && typeof (handle as RouteHandle).titleKey === 'string'
    ? (handle as RouteHandle).titleKey
    : undefined

/**
 * Sets `document.title` from the deepest matched route's `handle.titleKey`.
 * Gives every page a distinct, translated tab title (WCAG 2.4.2) and makes
 * browser history entries distinguishable.
 */
const DocumentTitle: FC = () => {
  const matches = useMatches()
  const { t } = useI18n()
  const titleKey = [...matches].reverse().map((match) => getTitleKey(match.handle)).find(Boolean)

  useEffect(() => {
    const appName = t('common.appName')
    document.title = titleKey ? `${t(titleKey)} · ${appName}` : appName
  }, [t, titleKey])

  return null
}

export default DocumentTitle
