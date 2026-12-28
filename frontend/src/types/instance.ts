export interface FormInstance {
  id: string
  templateId: string
  templateTitle?: string
  templateRawSchemaVersionId?: string
  createdBy: string
  dateCreated: string
  dateUpdated?: string
  currentStepIndex: number
  isClosed: boolean
  actors: {
    states: Array<{
      index: number
      name: string
      ownerRoleName?: string
      isTerminal?: boolean
      actor: string | string[]
      assignmentType?: 'user' | 'group' | 'department' | 'project'
      assignmentSourceId?: string
      assignmentSourceLabel?: string
      assignmentSourceKind?: 'group' | 'department' | 'project'
    }>
  }
}

export type WorkflowNoAccessReason = 'not_assigned' | 'no_visible_fields'

export interface WorkflowAccessContext {
  currentStepIndex: number
  assignedRoles: string[]
  effectiveRoles: string[]
  activeRoleName: string
  activeRoleNames: string[]
  stateOwnerRoleNames: string[]
  completionPolicy: import('./template').StateCompletionPolicy | null
  approvedRoleNames: string[]
  pendingRoleNames: string[]
  permissionMap: Record<string, 'hidden' | 'read' | 'write'>
  writableFieldKeys: string[]
  visibleFieldKeys: string[]
  canOpenForm: boolean
  noAccessReason: WorkflowNoAccessReason | null
  isCreator: boolean
  isAssignedToCurrentStep: boolean
  canSaveDraft: boolean
  canStart: boolean
  canTransition: boolean
}

export interface PaginatedInstances {
  data: FormInstance[]
  total: number
  limit: number
  offset: number
}

export interface WorkflowInstanceViewResponse {
  instance: Record<string, unknown>
  template: {
    id: string
    title: string
    description: string
  }
  rawSchemaVersion: {
    id: string
    versionNumber: number
  }
  draftPayload: import('./template').TemplateDraftPayload
  formData: Record<string, unknown>
  accessContext: WorkflowAccessContext
  schemaForRender: Record<string, unknown>
  uiSchemaForRender: Record<string, unknown>
  changedSinceSeen?: ChangedSinceSeen
}

export interface ChangedFieldSinceSeen {
  key: string
  label: string
  previous: unknown
  current: unknown
}

export interface ChangedSinceSeen {
  seenAt: string | null
  fields: ChangedFieldSinceSeen[]
}

export interface WorkflowTransitionNoAccessResponse {
  noAccessReason: WorkflowNoAccessReason
}

export type WorkflowTransitionResponse = WorkflowInstanceViewResponse | WorkflowTransitionNoAccessResponse
