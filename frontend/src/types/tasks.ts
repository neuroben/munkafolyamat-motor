export type TaskStatusFilter = 'all' | 'open' | 'closed'
export type TaskDateFieldFilter = 'updated' | 'created'
export type TaskDatePresetFilter = 'all' | 'today' | 'last7' | 'last30' | 'thisMonth' | 'custom'

export interface TaskFilters {
  titleQuery: string
  status: TaskStatusFilter
  dateField: TaskDateFieldFilter
  datePreset: TaskDatePresetFilter
  dateFrom: string
  dateTo: string
  actorQuery: string
}

export type ParticipationView = 'ahead' | 'completed'

export type MainTaskView = 'needsAction' | 'participation' | 'submitted' | 'group'
