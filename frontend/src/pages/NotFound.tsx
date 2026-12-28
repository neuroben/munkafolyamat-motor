import type { FC } from 'react'
import { Link } from 'react-router'
import { useI18n } from '../i18n/useI18n'
import { paths } from '../router/paths'

const NotFound: FC = () => {
  const { t } = useI18n()

  return (
    <div className="card">
      <div className="card-body">
        <h1 className="h4">{t('notFound.title')}</h1>
        <p className="text-muted mb-3">{t('notFound.description')}</p>
        <Link to={paths.templates()} className="btn btn-primary">
          {t('notFound.backHome')}
        </Link>
      </div>
    </div>
  )
}

export default NotFound
