export type FieldPermission = 'hidden' | 'read' | 'write'

export interface TemplateDraftRole {
  roleName: string
  displayName: string
  cardinality: 'single' | 'multi'
  required: boolean
}

export interface TemplateStateSlot {
  index: number
  name: string
  actor: string
  ownerRoleName?: string
  isTerminal?: boolean
  /**
   * Parallel owners of this state. When absent, derived from the legacy
   * single `ownerRoleName`. A single entry behaves exactly like the legacy
   * linear model.
   */
  ownerRoleNames?: string[]
  /**
   * When several roles share a state, decides when the state counts as
   * complete. Defaults to `all-of`.
   */
  completionPolicy?: TemplateStateCompletionPolicy
}

export type StateCompletionMode = 'all-of' | 'any-of' | 'at-least'

export interface TemplateStateCompletionPolicy {
  mode: StateCompletionMode
  /**
   * Only used with `at-least`: how many distinct owner roles must approve.
   * Clamped to 1..ownerRoleNames.length on normalize.
   */
  threshold?: number
}

export interface TemplateFieldRule {
  roleName: string
  stateIndex: number
  fieldKey: string
  permission: FieldPermission
}

export interface TemplateRoleTransitionSetting {
  roleName: string
  allowStatusJump: boolean
}

export interface TemplateDraftPayload {
  roles: TemplateDraftRole[]
  schema_json: Record<string, unknown>
  ui_schema_json: Record<string, unknown>
  states: TemplateStateSlot[]
  field_rules?: TemplateFieldRule[]
  role_transition_settings?: TemplateRoleTransitionSetting[]
  /**
   * Author-defined default approver assignments, keyed by role name.
   * Applied client-side when a submitter activates the template default;
   * the instance-create endpoint still requires explicit assignments.
   */
  defaultAssignments?: Record<string, RoleAssignmentSelection>
}

export type AssignmentSourceType = 'user' | 'group' | 'department' | 'project'

export type AssignmentSourceKind = 'group' | 'department' | 'project'

/**
 * One role-to-people mapping, shared by template defaults, saved presets
 * and the instance-create payload. Mirrors the frontend
 * `RoleAssignmentSelection` shape.
 */
export interface RoleAssignmentSelection {
  type: AssignmentSourceType
  sourceId: string
  sourceLabel: string
  sourceKind?: AssignmentSourceKind
  actorIds: string[]
}

const ASSIGNMENT_SOURCE_TYPES: readonly string[] = ['user', 'group', 'department', 'project']

const ASSIGNMENT_SOURCE_KINDS: readonly string[] = ['group', 'department', 'project']

export const isRoleAssignmentSelection = (value: unknown): value is RoleAssignmentSelection => {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return false
  }

  const entry = value as Record<string, unknown>
  if (!ASSIGNMENT_SOURCE_TYPES.includes(entry.type as string)) {
    return false
  }
  if (typeof entry.sourceId !== 'string' || !entry.sourceId.trim()) {
    return false
  }
  if (typeof entry.sourceLabel !== 'string' || !entry.sourceLabel.trim()) {
    return false
  }
  if (entry.sourceKind !== undefined && !ASSIGNMENT_SOURCE_KINDS.includes(entry.sourceKind as string)) {
    return false
  }
  if (
    entry.type !== 'user'
    && entry.sourceKind !== undefined
    && entry.sourceKind !== entry.type
  ) {
    return false
  }
  if (!Array.isArray(entry.actorIds) || entry.actorIds.length === 0) {
    return false
  }

  return entry.actorIds.every((id) => typeof id === 'string' && id.trim().length > 0)
}

export interface InstanceActorState {
  index: number
  name: string
  actor: string | string[]
  ownerRoleName: string
  isTerminal: boolean
  /**
   * Parallel owners, mirrored from the template at creation. Legacy
   * instances only carry the single `ownerRoleName`.
   */
  ownerRoleNames?: string[]
  completionPolicy?: TemplateStateCompletionPolicy
  /**
   * Per-role actor lists for parallel states. `actor` stays the flat union
   * for backward-compatible access checks.
   */
  roleActors?: Record<string, string[]>
  /**
   * Declarative assignment source per owner role, stored at creation.
   * Lets access checks resolve group/department/project membership live
   * instead of trusting the `roleActors` snapshot. Absent on legacy
   * instances, which keep snapshot semantics.
   */
  roleAssignmentSources?: Record<string, InstanceRoleAssignmentSource>
  assignmentType?: 'user' | 'group' | 'department' | 'project'
  assignmentSourceId?: string
  assignmentSourceLabel?: string
  assignmentSourceKind?: 'group' | 'department' | 'project'
}

/**
 * Where one role's actors come from. `type: 'user'` means the named
 * `roleActors` snapshot stays authoritative; tag types resolve live
 * against the directory on every access check.
 */
export interface InstanceRoleAssignmentSource {
  type: 'user' | 'group' | 'department' | 'project'
  sourceId?: string
  sourceLabel?: string
  sourceKind?: 'group' | 'department' | 'project'
}

/**
 * One recorded approval inside a (possibly parallel) workflow state.
 * Stored on the instance record under `actors.approvals`.
 */
export interface StateApproval {
  stateIndex: number
  roleName: string
  userId: string
  decidedAt: string
}

export type NoAccessReason = 'not_assigned' | 'no_visible_fields'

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

export interface WorkflowAccessContext {
  currentStepIndex: number
  assignedRoles: string[]
  effectiveRoles: string[]
  activeRoleName: string
  /**
   * Owner roles of the current state that contain the caller. Parallel
   * successor of the single `activeRoleName` (kept for compatibility).
   */
  activeRoleNames: string[]
  /**
   * Required owner roles of the current state (empty for terminal/unknown).
   */
  stateOwnerRoleNames: string[]
  completionPolicy: TemplateStateCompletionPolicy | null
  /** Owner roles of the current state that already approved. */
  approvedRoleNames: string[]
  /** Owner roles of the current state still waiting for approval. */
  pendingRoleNames: string[]
  permissionMap: Record<string, FieldPermission>
  writableFieldKeys: string[]
  visibleFieldKeys: string[]
  canOpenForm: boolean
  noAccessReason: NoAccessReason | null
  isCreator: boolean
  isAssignedToCurrentStep: boolean
  canSaveDraft: boolean
  canStart: boolean
  canTransition: boolean
}
