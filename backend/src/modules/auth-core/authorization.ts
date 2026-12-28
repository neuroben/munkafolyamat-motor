// Roles an administrator can assign; stored in `directus_users.app_role`.
export const ASSIGNABLE_ROLES = ['user', 'editor', 'admin'] as const

export type AssignableRole = (typeof ASSIGNABLE_ROLES)[number]

// The superadmin is never stored: it is the account named in SUPERADMIN_EMAIL,
// plus every account whose Directus role grants admin access.
export type AppRole = AssignableRole | 'superadmin'

export type Capability = 'templates:edit' | 'users:manage' | 'settings:manage' | 'sso:manage' | 'login-audit:manage'

// Each role includes everything the role before it can do. Access to workflow
// instances is not a capability: it always comes from taking part in them.
const ROLE_CAPABILITIES: Record<AppRole, readonly Capability[]> = {
  user: [],
  editor: ['templates:edit'],
  admin: ['templates:edit', 'users:manage', 'settings:manage'],
  superadmin: ['templates:edit', 'users:manage', 'settings:manage', 'sso:manage', 'login-audit:manage'],
}

export const isAssignableRole = (value: unknown): value is AssignableRole =>
  typeof value === 'string' && (ASSIGNABLE_ROLES as readonly string[]).includes(value)

export const normalizeAssignableRole = (value: unknown): AssignableRole => (isAssignableRole(value) ? value : 'user')

export const capabilitiesForRole = (role: AppRole): readonly Capability[] => ROLE_CAPABILITIES[role]

export const roleHasCapability = (role: AppRole, capability: Capability): boolean =>
  ROLE_CAPABILITIES[role].includes(capability)
