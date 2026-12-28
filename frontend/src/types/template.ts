import { RJSFSchema } from '@rjsf/utils'
import { RoleAssignmentSelection } from './user'

export type RoleCardinality = 'single' | 'multi'

export interface TemplateRoleSlot {
  name: string
  label: string
  cardinality: RoleCardinality
  required: boolean
}

export interface TemplateDraftRole {
  roleName: string
  displayName: string
  cardinality: RoleCardinality
  required: boolean
}

export interface TemplateStateSlot {
  index: number
  name: string
  actor: string
  ownerRoleName?: string
  isTerminal?: boolean
  ownerRoleNames?: string[]
  completionPolicy?: StateCompletionPolicy
}

export type StateCompletionMode = 'all-of' | 'any-of' | 'at-least'

export interface StateCompletionPolicy {
  mode: StateCompletionMode
  threshold?: number
}

export type FieldPermission = 'hidden' | 'read' | 'write'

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

export interface TemplatePermissionSchema {
  template_id: string
  field_rules: TemplateFieldRule[]
  role_transition_settings: TemplateRoleTransitionSetting[]
}

export interface TemplateDraftPayload {
  roles: TemplateDraftRole[]
  schema_json: RJSFSchema
  ui_schema_json: Record<string, unknown>
  states: TemplateStateSlot[]
  field_rules?: TemplateFieldRule[]
  role_transition_settings?: TemplateRoleTransitionSetting[]
  /**
   * Author-defined default approver assignments, keyed by role name.
   * Activated manually on the start page; never auto-applied.
   */
  defaultAssignments?: Record<string, RoleAssignmentSelection>
}

export interface Template {
  id: string
  title: string
  description: string
  templateVersion: TemplateVersion
  user_created: string
  date_created: string
  date_updated?: string
}

export interface TemplateVersion {
  id: string
  templateId: string
  version: number
  schema_json: RJSFSchema
  ui_schema_json: Record<string, unknown>
  roles_json: TemplateRoleSlot[]
  states_json: TemplateStateSlot[]
  user_created: string
  date_created: string
  notes: string
}


