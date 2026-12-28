import type { Capability } from '../auth-core/authorization.js'
import type { RouteMatch } from '../proxy/routePolicy.js'

/**
 * - `public`: no session needed
 * - `session`: any signed-in user; the handler still checks access to the item
 * - a capability: the user's role must grant it
 * - `own-or-users-manage`: the user's own record, or `users:manage`
 * - `session-in-handler`: the handler answers 401 itself (browser redirect)
 */
export type RouteAccess =
  | 'public'
  | 'session'
  | Capability
  | 'own-or-users-manage'
  | 'session-in-handler'

// A Record over every route type: a new route does not compile until it is
// listed here, so no route can end up unprotected by omission.
export const ROUTE_ACCESS: Record<RouteMatch['type'], RouteAccess> = {
  health: 'public',
  redirect: 'public',
  'api-not-found': 'public',
  'not-found': 'public',
  // The Directus Studio: it has its own login and gets no admin token here.
  proxy: 'public',

  'auth-me': 'public',
  'auth-config': 'public',
  'auth-session': 'public',
  'auth-logout': 'public',
  'auth-password-login': 'public',
  'saml-metadata': 'public',
  'saml-login': 'public',
  'saml-acs': 'public',

  'directory-users': 'session',
  'directory-tags': 'session',
  'user-avatar': 'session',
  'profile-get': 'session',
  'profile-update': 'session',
  'assignment-preset-list': 'session',
  'assignment-preset-create': 'session',
  'assignment-preset-update': 'session',
  'assignment-preset-delete': 'session',

  'workflow-instance-list': 'session',
  'workflow-instance-create': 'session',
  'workflow-instance-view': 'session',
  'workflow-instance-print': 'session',
  'workflow-instance-draft': 'session',
  'workflow-instance-transition': 'session',
  'workflow-instance-comments-list': 'session',
  'workflow-instance-comment-create': 'session',
  'workflow-instance-files-upload': 'session',
  'workflow-instance-file-delete': 'session',
  'workflow-instance-file-download': 'session-in-handler',

  'template-list': 'session',
  'template-detail': 'session',
  'template-editor': 'templates:edit',
  'template-create': 'templates:edit',
  'template-version-publish': 'templates:edit',

  'avatar-upload': 'own-or-users-manage',
  'admin-user-avatar-delete': 'own-or-users-manage',

  'admin-tag-types': 'users:manage',
  'admin-users-list': 'users:manage',
  'admin-user-view': 'users:manage',
  'admin-user-profile-update': 'users:manage',
  'admin-user-role-update': 'users:manage',
  'admin-user-status-update': 'users:manage',
  'admin-user-status-toggle': 'users:manage',
  'admin-user-archive': 'users:manage',
  'admin-user-activity': 'users:manage',
  'admin-user-tag-assignments': 'users:manage',
  'admin-users-bulk-tag-assign': 'users:manage',
  'admin-users-bulk-archive': 'users:manage',
  'admin-users-bulk-status-toggle': 'users:manage',
  'admin-tag-entities': 'users:manage',
  'admin-tag-entity-create': 'users:manage',
  'admin-tag-entity-update': 'users:manage',
  'admin-tag-entity-delete': 'users:manage',

  'admin-login-audit-list': 'login-audit:manage',
  'admin-login-audit-purge': 'login-audit:manage',
  'admin-settings': 'login-audit:manage',
  'admin-settings-update': 'login-audit:manage',

  'admin-sso-get': 'sso:manage',
  'admin-sso-update': 'sso:manage',
  'admin-sso-idp-preview': 'sso:manage',
  'admin-sso-sp-keypair': 'sso:manage',
}
