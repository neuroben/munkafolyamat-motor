import { generatePath } from 'react-router'

/**
 * Single source of truth for every client-side route pattern.
 * Route definitions (routes.tsx) and link builders (`paths`) both read from
 * here, so a renamed URL only has to change in one place.
 */
export const ROUTE_PATTERNS = {
  templates: '/',
  tasks: '/tasks',
  templateNew: '/template/new',
  templateEdit: '/template/:templateId',
  templatePermissions: '/template/:templateId/permission',
  templateView: '/form-view/template/:templateId',
  /** @deprecated pre-v8 URL, kept only as a redirect to `templateView`. */
  legacyTemplateView: '/form-view/:id',
  instanceView: '/form-view/instance/:instanceId',
  instancePrint: '/form-view/instance/:instanceId/print',
  workflowFileAccessDenied: '/workflow-file-access-denied',
  instanceStart: '/instance/start',
  instanceStartForTemplate: '/instance/start/:templateId',
  profile: '/profile',
  adminUsers: '/admin/users',
  login: '/login',
} as const

type RouteParamValue = string | number

/**
 * `generatePath` only rejects `null`/`undefined`; an empty string would
 * silently produce e.g. `/form-view/instance/`, which then matches a
 * different route. Reject it explicitly so broken links fail loudly.
 */
const requireParam = (name: string, value: RouteParamValue | null | undefined): string => {
  const normalized = String(value ?? '').trim()
  if (!normalized) {
    throw new Error(`Missing route param "${name}"`)
  }

  return normalized
}

export interface LoginPathOptions {
  returnPath?: string
  loggedOut?: boolean
}

/** Typed link builders — use these instead of string templates. */
export const paths = {
  templates: (): string => ROUTE_PATTERNS.templates,
  tasks: (): string => ROUTE_PATTERNS.tasks,
  templateNew: (): string => ROUTE_PATTERNS.templateNew,
  templateEdit: (templateId: RouteParamValue): string =>
    generatePath(ROUTE_PATTERNS.templateEdit, { templateId: requireParam('templateId', templateId) }),
  templatePermissions: (templateId: RouteParamValue): string =>
    generatePath(ROUTE_PATTERNS.templatePermissions, { templateId: requireParam('templateId', templateId) }),
  templateView: (templateId: RouteParamValue): string =>
    generatePath(ROUTE_PATTERNS.templateView, { templateId: requireParam('templateId', templateId) }),
  instanceView: (instanceId: RouteParamValue): string =>
    generatePath(ROUTE_PATTERNS.instanceView, { instanceId: requireParam('instanceId', instanceId) }),
  instancePrint: (instanceId: RouteParamValue): string =>
    generatePath(ROUTE_PATTERNS.instancePrint, { instanceId: requireParam('instanceId', instanceId) }),
  instanceStart: (templateId?: RouteParamValue | null): string =>
    templateId === undefined || templateId === null || String(templateId).trim() === ''
      ? ROUTE_PATTERNS.instanceStart
      : generatePath(ROUTE_PATTERNS.instanceStartForTemplate, { templateId: requireParam('templateId', templateId) }),
  workflowFileAccessDenied: (): string => ROUTE_PATTERNS.workflowFileAccessDenied,
  profile: (): string => ROUTE_PATTERNS.profile,
  adminUsers: (): string => ROUTE_PATTERNS.adminUsers,
  login: (options: LoginPathOptions = {}): string => {
    const params = new URLSearchParams()
    if (options.returnPath && options.returnPath !== '/') {
      params.set('return', options.returnPath)
    }
    if (options.loggedOut) {
      params.set('loggedOut', '1')
    }

    const query = params.toString()
    return query ? `${ROUTE_PATTERNS.login}?${query}` : ROUTE_PATTERNS.login
  },
} as const
