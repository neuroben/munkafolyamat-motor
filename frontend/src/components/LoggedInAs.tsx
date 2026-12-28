import { FC } from 'react'
import { User } from '../types'
import { useI18n } from '../i18n/useI18n'

type LoggedInAsProps = {
    currentUser: User | null
}

const LoggedInAs: FC<LoggedInAsProps> = ({ currentUser }) => {
  const { t } = useI18n()

  return (
    <div className="alert alert-info mb-3">
      <strong>{t('loggedInAs.label')}:</strong> {currentUser?.name ?? t('common.noUser')} ({currentUser?.email ?? '-'})
      <br />
      <small>
        {t('user.role')}: {currentUser?.role ?? '-'} | {t('user.department')}: {currentUser?.department ?? '-'}
      </small>
    </div>
  )
}

export default LoggedInAs
