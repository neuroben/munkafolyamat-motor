import { useEffect, useMemo, useState } from 'react'
import { getAllWorkflowInstances, invalidateInstancesCache } from '../api/getWorkflowInstances'
import { FormInstance, TaskFilters } from '../types'
import {
  filterTaskInstances,
  selectNeedsMyAction,
  selectNeedsMyGroupAction,
  selectParticipationInstances,
  selectStartedByMe,
} from '../utils/taskListUtils'

interface UseTaskListHookParams {
  currentUserId?: string
  filters: TaskFilters
}

interface UseTaskListHookResult {
  titleByTemplateId: Map<string, string>
  startedByMe: FormInstance[]
  needsMyAction: FormInstance[]
  needsMyGroupAction: FormInstance[]
  participationAheadInstances: FormInstance[]
  participationCompletedInstances: FormInstance[]
  refresh: () => void
  isLoading: boolean
  hasError: boolean
}

export const useTaskListHook = ({
  currentUserId,
  filters,
}: UseTaskListHookParams): UseTaskListHookResult => {
  const [refreshKey, setRefreshKey] = useState(0)
  const [result, setResult] = useState<{ userId?: string; refreshKey: number; instances: FormInstance[]; hasError: boolean }>({
    refreshKey: -1, instances: [], hasError: false,
  })
  const isLoading = !!currentUserId && (result.userId !== currentUserId || result.refreshKey !== refreshKey)
  const hasError = !isLoading && result.userId === currentUserId && result.hasError
  const instances = useMemo(() => result.userId === currentUserId ? result.instances : [], [currentUserId, result])

  useEffect(() => {
    let isCancelled = false
    if (!currentUserId) return
    // Refresh all summary pages together; a partially loaded collection must never determine counts.
    invalidateInstancesCache()
    getAllWorkflowInstances()
      .then((instances) => {
        if (isCancelled) {
          return
        }

        setResult({ userId: currentUserId, refreshKey, instances, hasError: false })
      })
      .catch(() => {
        if (!isCancelled) {
          setResult({ userId: currentUserId, refreshKey, instances: [], hasError: true })
        }
      })

    return () => {
      isCancelled = true
    }
  }, [currentUserId, refreshKey])

  const refresh = () => {
    setRefreshKey((prev) => prev + 1)
  }

  const titleByTemplateId = useMemo(
    () => new Map(instances.map((instance) => [instance.templateId, instance.templateTitle ?? instance.templateId])),
    [instances]
  )

  const filteredInstances = useMemo(
    () => filterTaskInstances(instances, {
      currentUserId,
      filters,
      titleByTemplateId,
    }),
    [currentUserId, filters, instances, titleByTemplateId]
  )

  const startedByMe = useMemo(
    () => selectStartedByMe(filteredInstances, currentUserId),
    [currentUserId, filteredInstances]
  )

  const needsMyAction = useMemo(
    () => selectNeedsMyAction(filteredInstances, currentUserId),
    [currentUserId, filteredInstances]
  )

  const needsMyGroupAction = useMemo(
    () => selectNeedsMyGroupAction(filteredInstances, currentUserId),
    [currentUserId, filteredInstances]
  )

  const participationAheadInstances = useMemo(
    () => selectParticipationInstances(filteredInstances, currentUserId, 'ahead'),
    [currentUserId, filteredInstances]
  )

  const participationCompletedInstances = useMemo(
    () => selectParticipationInstances(filteredInstances, currentUserId, 'completed'),
    [currentUserId, filteredInstances]
  )

  return {
    titleByTemplateId,
    startedByMe,
    needsMyAction,
    needsMyGroupAction,
    participationAheadInstances,
    participationCompletedInstances,
    refresh,
    isLoading,
    hasError,
  }
}
