import { useCallback, useState } from 'react'
import type { TemplateRoleSlot } from '../types'
import { useI18n } from '../i18n/useI18n'

interface UseRoleSlotsHookResult {
  roleSlots: TemplateRoleSlot[]
  addRoleSlot: () => void
  updateRoleSlot: (index: number, patch: Partial<TemplateRoleSlot>) => void
  removeRoleSlot: (index: number) => void
  setRoleSlots: (slots: TemplateRoleSlot[]) => void
  validateRoleSlots: () => { isValid: boolean; message: string }
}

const BASE_ROLE_NAME = 'beado'

const ROLE_NAME_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/

const createDefaultRoleSlot = (): TemplateRoleSlot => ({
  name: '',
  label: '',
  cardinality: 'single',
  required: false
})

const createBaseRoleSlot = (label: string): TemplateRoleSlot => ({
  name: BASE_ROLE_NAME,
  label,
  cardinality: 'single',
  required: true
})

const normalizeRoleSlots = (slots: TemplateRoleSlot[], baseLabel: string): TemplateRoleSlot[] => {
  const normalized = slots.map((slot, index) =>
    index === 0
      ? createBaseRoleSlot(baseLabel)
      : {
          name: slot.name ?? '',
          label: slot.label ?? '',
          cardinality: slot.cardinality,
          required: slot.required
        }
  )

  if (normalized.length === 0) {
    return [createBaseRoleSlot(baseLabel)]
  }

  return normalized
}

export const useRoleSlotsHook = (): UseRoleSlotsHookResult => {
  const { t } = useI18n()
  const baseRoleLabel = t('templateBuilder.defaultSubmitterLabel')
  const [roleSlots, setRoleSlots] = useState<TemplateRoleSlot[]>([createBaseRoleSlot(baseRoleLabel)])

  const addRoleSlot = useCallback((): void => {
    setRoleSlots((prev) => [...prev, createDefaultRoleSlot()])
  }, [])

  const updateRoleSlot = useCallback((index: number, patch: Partial<TemplateRoleSlot>): void => {
    if (index === 0) {
      return
    }

    setRoleSlots((prev) =>
      normalizeRoleSlots(
        prev.map((slot, slotIndex) => (slotIndex === index ? { ...slot, ...patch } : slot)),
        baseRoleLabel
      )
    )
  }, [baseRoleLabel])

  const removeRoleSlot = useCallback((index: number): void => {
    if (index === 0) {
      return
    }

    setRoleSlots((prev) => normalizeRoleSlots(prev.filter((_, slotIndex) => slotIndex !== index), baseRoleLabel))
  }, [baseRoleLabel])

  const setRoleSlotsFromImport = useCallback((slots: TemplateRoleSlot[]): void => {
    setRoleSlots(normalizeRoleSlots(slots, baseRoleLabel))
  }, [baseRoleLabel])

  const validateRoleSlots = useCallback((): { isValid: boolean; message: string } => {
    const normalizedNames = roleSlots.map((slot) => slot.name.trim().toLowerCase())

    for (let index = 0; index < roleSlots.length; index += 1) {
      const slot = roleSlots[index]
      const trimmedName = slot.name.trim()

      if (!trimmedName || !slot.label.trim()) {
        return { isValid: false, message: t('templateBuilder.eachRoleNeedsName') }
      }

      if (index > 0 && !ROLE_NAME_PATTERN.test(trimmedName)) {
        return { isValid: false, message: t('templateBuilder.roleNameInvalid', { name: trimmedName }) }
      }
    }

    const uniqueNameCount = new Set(normalizedNames).size
    if (uniqueNameCount !== normalizedNames.length) {
      return { isValid: false, message: `${t('templateBuilder.roleName')}: ${t('validation.invalidValue')}` }
    }

    return { isValid: true, message: '' }
  }, [roleSlots, t])

  return {
    roleSlots,
    addRoleSlot,
    updateRoleSlot,
    removeRoleSlot,
    setRoleSlots: setRoleSlotsFromImport,
    validateRoleSlots
  }
}
