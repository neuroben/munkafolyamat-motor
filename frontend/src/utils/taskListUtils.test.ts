import { describe, expect, it } from 'vitest'
import type { FormInstance } from '../types'
import { selectNeedsMyAction, selectNeedsMyGroupAction } from './taskListUtils'

const instance = (
  overrides: Partial<FormInstance> & Pick<FormInstance, 'id' | 'currentStepIndex' | 'actors'>
): FormInstance => ({
  templateId: 'template-1',
  createdBy: 'creator-1',
  dateCreated: '2026-07-16T10:00:00.000Z',
  isClosed: false,
  ...overrides,
})

describe('task list group assignments', () => {
  it('puts an active group assignment only in group tasks', () => {
    const groupTask = instance({
      id: 'group-task',
      currentStepIndex: 1,
      actors: {
        states: [
          {
            index: 1,
            name: 'Review',
            actor: ['user-1', 'user-2'],
            assignmentType: 'group',
            assignmentSourceId: 'group-1',
          },
        ],
      },
    })

    expect(selectNeedsMyGroupAction([groupTask], 'user-1')).toEqual([groupTask])
    expect(selectNeedsMyAction([groupTask], 'user-1')).toEqual([])
  })

  it('excludes terminal and closed states from group tasks', () => {
    const terminalTask = instance({
      id: 'terminal-task',
      currentStepIndex: 2,
      actors: {
        states: [
          { index: 2, name: 'Completed', actor: '', isTerminal: true },
        ],
      },
    })
    const closedTask = instance({
      id: 'closed-task',
      currentStepIndex: 1,
      isClosed: true,
      actors: {
        states: [
          { index: 1, name: 'Review', actor: 'user-1', assignmentType: 'group' },
        ],
      },
    })

    expect(selectNeedsMyGroupAction([terminalTask, closedTask], 'user-1')).toEqual([])
  })
})
