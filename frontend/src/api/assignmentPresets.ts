import { AssignmentPreset, RoleAssignmentSelection } from '../types'
import { gatewayData } from './httpClient'

const presetsPath = (suffix = ''): string => `/assignment-presets${suffix}`

export const listAssignmentPresets = async (templateId: string): Promise<AssignmentPreset[]> =>
  gatewayData<AssignmentPreset[]>(presetsPath(`?templateId=${encodeURIComponent(templateId)}`), 'Failed to load assignment presets', {
    method: 'GET',
  })

export interface CreateAssignmentPresetInput {
  templateId: string
  name: string
  isPublic: boolean
  assignments: Record<string, RoleAssignmentSelection>
}

export const createAssignmentPreset = async (input: CreateAssignmentPresetInput): Promise<AssignmentPreset> =>
  gatewayData<AssignmentPreset>(presetsPath(), 'Failed to save assignment preset', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  })

export interface UpdateAssignmentPresetInput {
  name?: string
  isPublic?: boolean
  assignments?: Record<string, RoleAssignmentSelection>
}

export const updateAssignmentPreset = async (id: number, patch: UpdateAssignmentPresetInput): Promise<AssignmentPreset> =>
  gatewayData<AssignmentPreset>(presetsPath(`/${id}`), 'Failed to update assignment preset', {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(patch),
  })

export const deleteAssignmentPreset = async (id: number): Promise<{ deleted: number }> =>
  gatewayData<{ deleted: number }>(presetsPath(`/${id}`), 'Failed to delete assignment preset', {
    method: 'DELETE',
  })
