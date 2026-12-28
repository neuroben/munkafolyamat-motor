import { FC, ReactNode, useContext } from 'react'
import { Link } from 'react-router'
import { UserContext } from '../context/UserContext'
import { useI18n } from '../i18n/useI18n'
import { paths } from '../router/paths'
import type { Capability } from '../types'

interface RequireCapabilityProps {
  capability: Capability
  children: ReactNode
}

/** Shapes the interface only: the backend enforces every capability itself. */
const RequireCapability: FC<RequireCapabilityProps> = ({ capability, children }) => {
  const context = useContext(UserContext)
  const { t } = useI18n()

  if (context?.capabilities.includes(capability)) {
    return <>{children}</>
  }

  return (
    <div className="card">
      <div className="card-body">
        <h5 className="mb-2">{t('capability.deniedTitle')}</h5>
        <p className="text-muted mb-3">{t('capability.deniedDescription')}</p>
        <Link to={paths.templates()} className="btn btn-outline-secondary">
          {t('common.back')}
        </Link>
      </div>
    </div>
  )
}

export default RequireCapability
