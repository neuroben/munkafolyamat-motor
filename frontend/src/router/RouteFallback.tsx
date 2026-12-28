import type { FC } from 'react'
import { useI18n } from '../i18n/useI18n'

/** Shown while a lazy route module is loading on the very first page load. */
const RouteFallback: FC = () => {
  const { t } = useI18n()

  return (
    <div className="card">
      <div className="card-body d-flex align-items-center gap-2" role="status">
        <div className="spinner-border spinner-border-sm" aria-hidden="true"></div>
        <span>{t('routeFallback.loadingPage')}</span>
      </div>
    </div>
  )
}

export default RouteFallback
