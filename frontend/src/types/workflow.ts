export type FormState = 'Draft' | 'Submitted' | 'Closed' | 'Rejected'

export const FORM_STATE_SEQUENCE: FormState[] = [
  'Draft',
  'Submitted',
  'Closed',
  'Rejected'
]

/** What a status colour means, the same everywhere in the app. */
export type StatusTone = 'neutral' | 'info' | 'success' | 'warning' | 'danger'

export const getStatusTone = (state: FormState): StatusTone => {
  switch (state) {
    case 'Submitted':
      return 'info'
    case 'Closed':
      return 'success'
    case 'Rejected':
      return 'danger'
    default:
      return 'neutral'
  }
}

export const getStatusLabelKey = (
  state: FormState
): 'formState.draft' | 'formState.submitted' | 'formState.closed' | 'formState.rejected' => {
  const labels: Record<FormState, 'formState.draft' | 'formState.submitted' | 'formState.closed' | 'formState.rejected'> = {
    Draft: 'formState.draft',
    Submitted: 'formState.submitted',
    Closed: 'formState.closed',
    Rejected: 'formState.rejected',
  }

  return labels[state]
}

export const getStatusLabel = (
  state: FormState,
  translate: (key: 'formState.draft' | 'formState.submitted' | 'formState.closed' | 'formState.rejected') => string,
  templateStateName?: string
): string => {
  if (state === 'Submitted' && typeof templateStateName === 'string' && templateStateName.trim().length > 0) {
    return templateStateName.trim()
  }

  return translate(getStatusLabelKey(state))
}
