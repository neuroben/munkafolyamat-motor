import type { DirectoryAssignmentType } from '../types'

export const getAssignmentTypeTranslationKey = (type: DirectoryAssignmentType) => {
  switch (type) {
    case 'user':
      return 'startInstance.assignmentTypeUser' as const
    case 'group':
      return 'startInstance.assignmentTypeGroup' as const
    case 'department':
      return 'startInstance.assignmentTypeDepartment' as const
    case 'project':
      return 'startInstance.assignmentTypeProject' as const
  }
}
