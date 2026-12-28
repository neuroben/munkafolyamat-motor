import { beforeEach, describe, expect, it, vi } from 'vitest'
import { DirectoryService } from '../modules/directory/directoryService.js'
import type { DirectusApiClient } from '../modules/directus/directusApiClient.js'

interface RecordedCall {
  path: string
  query: Record<string, unknown>
}

const buildService = (handler: (path: string, query: Record<string, unknown>) => unknown) => {
  const calls: RecordedCall[] = []
  const readJson = vi.fn(async (path: string, options: { query?: Record<string, unknown> }) => {
    const query = options.query ?? {}
    calls.push({ path, query })
    return handler(path, query) as { data?: unknown }
  })
  const client = { readJson } as unknown as DirectusApiClient
  return { service: new DirectoryService(client), calls, readJson }
}

const adminRole = (id: string, parent: string | null = null) => ({
  id,
  parent,
  policies: [{ policy: { admin_access: true } }],
})

const plainRole = (id: string, parent: string | null = null) => ({
  id,
  parent,
  policies: [{ policy: { admin_access: false } }],
})

describe('DirectoryService admin access (Directus v12 role policies)', () => {
  beforeEach(() => {
    process.env.ADMIN_ALLOWLIST_EMAILS = ''
    process.env.SUPERADMIN_EMAIL = ''
  })

  it('grants admin through the role policy chain, including parent roles', async () => {
    const { service, calls } = buildService((path) => {
      if (path === '/users/user-1') {
        return { data: { id: 'user-1', email: 'lead@example.com', role: 'role-child' } }
      }

      if (path === '/roles') {
        return { data: [plainRole('role-child', 'role-parent'), adminRole('role-parent')] }
      }

      throw new Error(`unexpected path ${path}`)
    })

    await expect(service.isUserAdmin('user-1')).resolves.toBe(true)
    expect(calls.some((call) => call.path === '/users/user-1')).toBe(true)
    expect(calls.some((call) => call.path === '/roles')).toBe(true)
  })

  it('denies admin for role-less users and roles without admin policies', async () => {
    const { service } = buildService((path) => {
      if (path === '/users/plain-user') {
        return { data: { id: 'plain-user', email: 'plain@example.com', role: null } }
      }

      if (path === '/users/role-user') {
        return { data: { id: 'role-user', email: 'role@example.com', role: 'role-plain' } }
      }

      if (path === '/roles') {
        return { data: [plainRole('role-plain')] }
      }

      throw new Error(`unexpected path ${path}`)
    })

    await expect(service.isUserAdmin('plain-user')).resolves.toBe(false)
    await expect(service.isUserAdmin('role-user')).resolves.toBe(false)
  })

  it('builds display names in Hungarian order', async () => {
    const { service } = buildService((path) => (path === '/users'
      ? { data: [{ id: 'user-1', first_name: 'Ferenc', last_name: 'Nagy', email: 'nagy.ferenc@demo.hu', status: 'active' }] }
      : { data: [] }))

    const [user] = await service.listUsers()

    expect(user?.name).toBe('Nagy Ferenc')
  })

  it('asks for every user, not only the first page of Directus', async () => {
    const { service, calls } = buildService(() => ({ data: [] }))

    await service.listUsers()

    expect(calls.find((call) => call.path === '/users')?.query).toMatchObject({ limit: -1 })
  })

  it('honors the email allowlist without role lookups', async () => {
    process.env.ADMIN_ALLOWLIST_EMAILS = 'boss@example.com'
    const { service, calls } = buildService((path) => {
      if (path === '/users/boss') {
        return { data: { id: 'boss', email: 'boss@example.com', role: null } }
      }

      throw new Error(`unexpected path ${path}`)
    })

    await expect(service.isUserAdmin('boss')).resolves.toBe(true)
    expect(calls).toHaveLength(1)
  })

  it.each([
    ['editor', 'editor'],
    ['admin', 'admin'],
    ['user', 'user'],
    ['superuser', 'user'],
    ['superadmin', 'user'],
    [null, 'user'],
  ])('reads app_role %s as %s', async (stored, expected) => {
    const { service } = buildService(() => ({
      data: { id: 'user-1', email: 'user@example.com', role: null, app_role: stored },
    }))

    await expect(service.getUserRole('user-1')).resolves.toBe(expected)
  })

  it('never lets app_role lower a Directus administrator or an allowlisted user', async () => {
    process.env.ADMIN_ALLOWLIST_EMAILS = 'boss@example.com'
    const { service } = buildService((path) => {
      if (path === '/users/boss') {
        return { data: { id: 'boss', email: 'boss@example.com', role: null, app_role: 'user' } }
      }

      if (path === '/users/root') {
        return { data: { id: 'root', email: 'root@example.com', role: 'role-admin', app_role: 'user' } }
      }

      return { data: [adminRole('role-admin')] }
    })

    await expect(service.getUserRole('boss')).resolves.toBe('admin')
    await expect(service.getUserRole('root')).resolves.toBe('superadmin')
  })

  it('makes the SUPERADMIN_EMAIL account a superadmin without role lookups', async () => {
    process.env.SUPERADMIN_EMAIL = 'Root@Example.com'
    const { service, calls } = buildService(() => ({
      data: { id: 'root', email: 'root@example.com', role: 'role-plain', app_role: 'user' },
    }))

    await expect(service.getUserRole('root')).resolves.toBe('superadmin')
    await expect(service.isUserAdmin('root')).resolves.toBe(true)
    expect(calls.every((call) => call.path !== '/roles')).toBe(true)
  })

  it('locks the configured roles in the user list', async () => {
    process.env.SUPERADMIN_EMAIL = 'root@example.com'
    process.env.ADMIN_ALLOWLIST_EMAILS = 'boss@example.com'
    const { service } = buildService((path) => (path === '/users'
      ? {
        data: [
          { id: 'root', email: 'root@example.com', status: 'active', app_role: 'user' },
          { id: 'boss', email: 'boss@example.com', status: 'active', app_role: 'user' },
          { id: 'anna', email: 'anna@example.com', status: 'active', app_role: 'editor' },
        ],
      }
      : { data: [] }))

    const roles = Object.fromEntries((await service.listUsers()).map((user) => [user.id, [user.appRole, user.isRoleLocked]]))

    expect(roles).toEqual({ root: ['superadmin', true], boss: ['admin', true], anna: ['editor', false] })
  })

  it('denies admin when Directus is unreachable instead of throwing', async () => {
    const { service } = buildService(() => {
      throw new Error('connection refused')
    })

    await expect(service.isUserAdmin('anyone')).resolves.toBe(false)
  })
})
