import { FC, useState } from 'react'
import { useI18n } from '../i18n/useI18n'
import type { TemplateRoleSlot, TemplateStateSlot } from '../types'
import { getSubmitterRoleName } from '../utils/templateWorkflowUtils'
import ConfirmDialog from './ConfirmDialog'
import InfoTooltip from './InfoTooltip'

interface TemplateStepsSectionProps {
  roleSlots: TemplateRoleSlot[]
  stateSlots: TemplateStateSlot[]
  onAdd: () => void
  onUpdate: (index: number, patch: Partial<TemplateStateSlot>) => void
  onRemove: (index: number) => void
}

const POLICIES = [
  { mode: 'all-of', label: 'templateBuilder.policyAllOf' },
  { mode: 'any-of', label: 'templateBuilder.policyAnyOf' },
  { mode: 'at-least', label: 'templateBuilder.policyAtLeast' },
] as const

const getOwners = (slot: TemplateStateSlot): string[] => {
  if (Array.isArray(slot.ownerRoleNames) && slot.ownerRoleNames.length > 0) {
    return slot.ownerRoleNames
  }
  return slot.ownerRoleName ? [slot.ownerRoleName] : []
}

/** The steps after the submission, with the roles that decide in them. One row is edited at a time. */
const TemplateStepsSection: FC<TemplateStepsSectionProps> = ({ roleSlots, stateSlots, onAdd, onUpdate, onRemove }) => {
  const { t } = useI18n()
  const [editedIndex, setEditedIndex] = useState<number | null>(null)
  const [indexToDelete, setIndexToDelete] = useState<number | null>(null)
  // A new role can own a step only after it got its identifier.
  const roles = roleSlots.filter((role) => role.name)
  const submitterRoleName = getSubmitterRoleName(roleSlots)

  const describeOwner = (owner: string): string => roles.find((role) => role.name === owner)?.label || owner

  const remove = (index: number): void => {
    setEditedIndex(null)
    onRemove(index)
  }

  return (
    <section aria-labelledby="template-steps-title">
      <div className="template-builder__section-head">
        <h2 id="template-steps-title" className="h5 mb-0">{t('templateBuilder.stepsTitle')}</h2>
        <button
          type="button"
          className="btn btn-link btn-sm"
          onClick={() => {
            onAdd()
            setEditedIndex(stateSlots.length)
          }}
        >
          {t('templateBuilder.addStep')}
        </button>
      </div>

      {stateSlots.length <= 1 ? (
        <p className="template-builder__empty">{t('templateBuilder.noSteps')}</p>
      ) : (
        <table className="table align-middle app-flow-table template-builder__table">
          <thead>
            <tr>
              <th>{t('templateBuilder.stepName')}</th>
              <th>{t('templateBuilder.stepOwners')}</th>
              <th><span className="visually-hidden">{t('common.actions')}</span></th>
            </tr>
          </thead>
          <tbody>
            {stateSlots.map((slot, index) => {
              // The first state is the submission itself, always owned by the submitter.
              if (index === 0) return null

              const owners = getOwners(slot)
              const policy = slot.completionPolicy ?? { mode: 'all-of' as const }
              const threshold = Math.min(policy.threshold ?? 1, owners.length)
              const name = slot.name.trim() || t('templateBuilder.unnamedStep')
              const isEdited = editedIndex === index

              return (
                <tr key={index} className={isEdited ? 'is-edited' : undefined}>
                  <td className="fw-semibold">
                    <div className="template-builder__step-name">
                      <span className="template-builder__step-number">{index}.</span>
                      {isEdited ? (
                        <input
                          type="text"
                          className="form-control"
                          aria-label={`${t('templateBuilder.stepName')} (${index}.)`}
                          placeholder={t('templateBuilder.stepNamePlaceholder')}
                          value={slot.name}
                          autoFocus
                          onChange={(event) => onUpdate(index, { name: event.target.value })}
                          onKeyDown={(event) => {
                            if (event.key === 'Enter') setEditedIndex(null)
                          }}
                        />
                      ) : (
                        <span className={slot.name.trim() ? undefined : 'text-muted fw-normal'}>{name}</span>
                      )}
                    </div>
                  </td>
                  <td>
                    {isEdited ? (
                      <>
                        <div className="template-builder__choices" role="group" aria-label={`${t('templateBuilder.stepOwners')}: ${name}`}>
                          {/* The submitter cannot decide on their own request; an old tick can still be removed. */}
                          {roles.filter((role) => role.name !== submitterRoleName || owners.includes(role.name)).map((role) => (
                            <label key={role.name} className="form-check">
                              <input
                                type="checkbox"
                                className="form-check-input"
                                checked={owners.includes(role.name)}
                                onChange={(event) => onUpdate(index, {
                                  ownerRoleNames: event.target.checked
                                    ? [...owners, role.name]
                                    : owners.filter((owner) => owner !== role.name),
                                })}
                              />
                              <span className="form-check-label">{role.label || role.name}</span>
                            </label>
                          ))}
                        </div>
                        {owners.length >= 2 && (
                          <div className="template-builder__choices" role="radiogroup" aria-label={`${t('templateBuilder.completionPolicyLabel')}: ${name}`}>
                            <span className="template-builder__choices-label">
                              {t('templateBuilder.completionPolicyLabel')} <InfoTooltip text={t('templateBuilder.completionPolicyHelp')} />
                            </span>
                            {POLICIES.map(({ mode, label }) => (
                              <label key={mode} className="form-check">
                                <input
                                  type="radio"
                                  className="form-check-input"
                                  name={`step-${index}-policy`}
                                  checked={policy.mode === mode}
                                  onChange={() => onUpdate(index, {
                                    completionPolicy: mode === 'at-least' ? { mode, threshold } : { mode },
                                  })}
                                />
                                <span className="form-check-label">{t(label)}</span>
                              </label>
                            ))}
                            {policy.mode === 'at-least' && (
                              <span className="template-builder__threshold">
                                <input
                                  type="number"
                                  className="form-control form-control-sm"
                                  min={1}
                                  max={owners.length}
                                  value={threshold}
                                  aria-label={t('templateBuilder.completionPolicyLabel')}
                                  onChange={(event) => onUpdate(index, {
                                    completionPolicy: {
                                      mode: 'at-least',
                                      threshold: Math.min(Math.max(1, Number(event.target.value) || 1), owners.length),
                                    },
                                  })}
                                />
                                {t('templateBuilder.policyThresholdOf', { count: String(owners.length) })}
                              </span>
                            )}
                          </div>
                        )}
                      </>
                    ) : (
                      <>
                        <span className={owners.length > 0 ? undefined : 'text-muted'}>
                          {owners.map(describeOwner).join(', ') || t('startInstance.assignmentTypeNone')}
                        </span>
                        {owners.length >= 2 && (
                          <small className="template-builder__note">
                            {policy.mode === 'at-least'
                              ? t('templateBuilder.policyAtLeastSummary', { threshold: String(threshold) })
                              : t(policy.mode === 'any-of' ? 'templateBuilder.policyAnyOf' : 'templateBuilder.policyAllOf')}
                          </small>
                        )}
                      </>
                    )}
                  </td>
                  <td className="text-end">
                    <button
                      type="button"
                      className="btn btn-link btn-sm"
                      aria-label={`${t(isEdited ? 'formBuilder.done' : 'templateBuilder.editRow')}: ${name}`}
                      onClick={() => setEditedIndex(isEdited ? null : index)}
                    >
                      {t(isEdited ? 'formBuilder.done' : 'templateBuilder.editRow')}
                    </button>
                    <button
                      type="button"
                      className="btn btn-link btn-sm app-flow__danger"
                      aria-label={`${t('templateBuilder.deleteStepTitle')}: ${name}`}
                      onClick={() => (slot.name.trim() ? setIndexToDelete(index) : remove(index))}
                    >
                      {t('formBuilder.delete')}
                    </button>
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      )}

      {indexToDelete !== null && stateSlots[indexToDelete] && (
        <ConfirmDialog
          title={t('templateBuilder.deleteStepTitle')}
          confirmLabel={t('formBuilder.delete')}
          onConfirm={() => remove(indexToDelete)}
          onClose={() => setIndexToDelete(null)}
        >
          <p className="mb-0">{t('templateBuilder.deleteStepConfirm', { name: stateSlots[indexToDelete].name })}</p>
          <p className="text-muted mt-2 mb-0">{t('templateBuilder.deleteStepConsequence')}</p>
        </ConfirmDialog>
      )}
    </section>
  )
}

export default TemplateStepsSection
