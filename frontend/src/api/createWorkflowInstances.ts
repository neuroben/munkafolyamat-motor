import { invalidateInstancesCache } from './getWorkflowInstances'
import { gatewayJsonData } from './httpClient'
import { RoleAssignmentSelection } from '../types'

export const createWorkflowInstance = async (payload: {
  template_id: string
  assignments: Record<string, RoleAssignmentSelection | null>
}) => {
  const data = await gatewayJsonData<Record<string, unknown> | null>(
    '/workflow-instances',
    'Workflow instance create failed',
    payload,
  )
  invalidateInstancesCache()
  return data ?? null
}
