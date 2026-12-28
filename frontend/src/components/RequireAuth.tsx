import { FC, ReactNode, useContext } from 'react'
import { Navigate, useLocation } from 'react-router'
import { paths } from '../router/paths'
import { UserContext } from '../context/UserContext'
import { useI18n } from '../i18n/useI18n'

interface RequireAuthProps {
  children: ReactNode
}

const RequireAuth: FC<RequireAuthProps> = ({ children }) => {
  const context = useContext(UserContext)
  const location = useLocation()
  const { t } = useI18n()

  if (!context || context.isLoading) {
    return (
      <div className="d-flex justify-content-center py-5">
        <div className="spinner-border" role="status" aria-hidden="true"></div>
        <span className="visually-hidden">{t('routeFallback.loadingPage')}</span>
      </div>
    )
  }

  if (!context.currentUser) {
    const returnPath = `${location.pathname}${location.search}`
    return <Navigate to={paths.login({ returnPath })} replace />
  }

  return <>{children}</>
}

export default RequireAuth
