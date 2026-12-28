import { useCallback, useState } from 'react'
import { StateCompletionPolicy, TemplateStateSlot } from '../types'
import { useI18n } from '../i18n/useI18n'

interface UseStateSlotsHookResult {
  stateSlots: TemplateStateSlot[]
  addStateSlot: () => void
  updateStateSlot: (index: number, patch: Partial<TemplateStateSlot>) => void
  removeStateSlot: (index: number) => void
  setStateSlots: (slots: TemplateStateSlot[]) => void
}

const BASE_OWNER_ROLE_NAME = 'beado'

const createDefaultStateSlot = (index: number, baseStateName: string): TemplateStateSlot => ({
  index,
  name: index === 0 ? baseStateName : '',
  actor: '',
  ownerRoleName: index === 0 ? BASE_OWNER_ROLE_NAME : '',
  ownerRoleNames: index === 0 ? [BASE_OWNER_ROLE_NAME] : [],
  completionPolicy: { mode: 'all-of' },
})

const normalizeCompletionPolicy = (policy: TemplateStateSlot['completionPolicy']): StateCompletionPolicy => {
  const mode = policy?.mode === 'any-of' || policy?.mode === 'at-least' || policy?.mode === 'all-of'
    ? policy.mode
    : 'all-of'

  if (mode !== 'at-least') {
    return { mode }
  }

  const threshold = Number(policy?.threshold)
  return { mode, threshold: Number.isFinite(threshold) ? Math.max(1, Math.floor(threshold)) : 1 }
}

const normalizeStateSlots = (slots: TemplateStateSlot[], baseStateName: string): TemplateStateSlot[] => {
  const normalized = slots.map((slot, index) => {
    const ownerRoleNames = index === 0
      ? [BASE_OWNER_ROLE_NAME]
      : Array.from(new Set(
        (Array.isArray(slot.ownerRoleNames) ? slot.ownerRoleNames : [])
          .concat(typeof slot.ownerRoleName === 'string' ? [slot.ownerRoleName] : [])
          .filter((name): name is string => typeof name === 'string' && name.trim().length > 0)
          .map((name) => name.trim())
      ))

    return {
      index,
      name: index === 0
        ? (slot.name?.trim() ? slot.name.trim() : baseStateName)
        : slot.name ?? '',
      actor: '',
      ownerRoleName: index === 0 ? BASE_OWNER_ROLE_NAME : (ownerRoleNames[0] ?? (typeof slot.ownerRoleName === 'string' ? slot.ownerRoleName.trim() : '')),
      ownerRoleNames,
      completionPolicy: normalizeCompletionPolicy(slot.completionPolicy),
    }
  })

  if (normalized.length === 0) {
    return [createDefaultStateSlot(0, baseStateName)]
  }

  return normalized
}

export const useStateSlotsHook = (): UseStateSlotsHookResult => {
  const { t } = useI18n()
  const baseStateName = t('formState.draft')
  const [stateSlots, setStateSlots] = useState<TemplateStateSlot[]>([createDefaultStateSlot(0, baseStateName)])

  const addStateSlot = useCallback((): void => {
    setStateSlots((prev) => [...prev, createDefaultStateSlot(prev.length, baseStateName)])
  }, [baseStateName])

  const updateStateSlot = useCallback((index: number, patch: Partial<TemplateStateSlot>): void => {
    setStateSlots((prev) =>
      normalizeStateSlots(
        prev.map((slot, slotIndex) => {
          if (slotIndex !== index) {
            return slot
          }

          return {
            ...slot,
            ...patch,
            ownerRoleName:
              typeof patch.ownerRoleName === 'string'
                ? patch.ownerRoleName
                : Array.isArray(patch.ownerRoleNames)
                  ? (patch.ownerRoleNames[0] ?? '')
                  : slot.ownerRoleName ?? '',
          }
        }),
        baseStateName
      )
    )
  }, [baseStateName])

  const removeStateSlot = useCallback((index: number): void => {
    if (index === 0) {
      return
    }

    setStateSlots((prev) =>
      normalizeStateSlots(
        prev.filter((_, slotIndex) => slotIndex !== index),
        baseStateName
      )
    )
  }, [baseStateName])

  const setStateSlotsFromImport = useCallback((slots: TemplateStateSlot[]): void => {
    setStateSlots(normalizeStateSlots(slots, baseStateName))
  }, [baseStateName])

  return {
    stateSlots,
    addStateSlot,
    updateStateSlot,
    removeStateSlot,
    setStateSlots: setStateSlotsFromImport
  }
}
