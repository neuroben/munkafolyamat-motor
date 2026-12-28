import { FC } from 'react'
import { paths } from '../router/paths'
import FormAccessDeniedState from '../components/FormAccessDeniedState'
import { useI18n } from '../i18n/useI18n'

const WorkflowFileAccessDenied: FC = () => {
  const { t } = useI18n()

  return (
    <FormAccessDeniedState
      title={t('workflowFileAccessDenied.title')}
      description={t('workflowFileAccessDenied.description')}
      backLabel={t('formViewer.backToTasks')}
      backHref={paths.tasks()}
    />
  )
}

export default WorkflowFileAccessDenied
