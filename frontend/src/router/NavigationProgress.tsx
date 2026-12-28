import type { FC } from 'react'
import { useNavigation } from 'react-router'
import { useI18n } from '../i18n/useI18n'

/**
 * Thin top progress bar while the router is loading the next route (lazy
 * chunk download or loader). With route-level `lazy` the current page stays
 * visible during that time, so this is the user's only feedback. The bar
 * fades in after a short delay (CSS) so fast navigations do not flash.
 */
const NavigationProgress: FC = () => {
  const navigation = useNavigation()
  const { t } = useI18n()

  if (navigation.state === 'idle') {
    return null
  }

  return (
    <div className="app-route-progress" role="progressbar" aria-label={t('routeFallback.navigating')} aria-busy="true">
      <div className="app-route-progress__bar" />
    </div>
  )
}

export default NavigationProgress
