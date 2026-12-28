type TranslateFn = (key: string, params?: Record<string, string | number>) => string

const MESSAGE_KEYS: Record<string, string> = {
  NO_DECISION_STEP: 'workflowProblems.noDecisionStep',
  STEP_NOT_VISIBLE: 'workflowProblems.stepNotVisible',
  SUBMITTER_DECIDES: 'workflowProblems.submitterDecides',
  REQUIRED_FIELD_UNREACHABLE: 'workflowProblems.requiredFieldUnreachable',
}

/** What the server found missing for a template to be startable; empty when nothing. */
export const describeWorkflowProblems = (problems: unknown, t: TranslateFn): string => {
  const messages = (Array.isArray(problems) ? problems as Array<{ code?: unknown; names?: unknown }> : []).flatMap(({ code, names }) => {
    const key = MESSAGE_KEYS[String(code)]
    return key ? [t(key, { names: Array.isArray(names) ? names.join(', ') : '' })] : []
  })
  return messages.length > 0 ? [t('workflowProblems.notStartable'), ...messages].join(' ') : ''
}
