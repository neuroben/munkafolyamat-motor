import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { AdminUsersService } from '../modules/admin-users/adminUsersService.js'
import { DirectoryService } from '../modules/directory/directoryService.js'
import type { DirectusApiClient } from '../modules/directus/directusApiClient.js'

const profile = (overrides: Record<string, string> = {}) => ({
  first_name: 'Anna',
  last_name: 'Kiss',
  email: 'anna@example.com',
  title: 'Oktató',
  department: 'Informatika',
  status: 'active',
  ...overrides,
})

/** The real directory rules over an in-memory /users table. */
const createService = () => {
  const users: Array<Record<string, unknown>> = [
    { id: 'root', email: 'Root@Example.com', status: 'active', app_role: 'user' },
    { id: 'boss', email: 'boss@example.com', status: 'active', app_role: 'user' },
    { id: 'studio', email: 'studio@example.com', status: 'active', role: 'role-admin' },
    { id: 'sleeping', email: 'sleeping@example.com', status: 'suspended', app_role: 'user' },
    { id: 'anna', email: 'anna@example.com', status: 'active', app_role: 'admin' },
    { id: 'bela', email: 'bela@example.com', status: 'suspended', app_role: 'user' },
  ]
  const patches: Array<{ id: string; body: Record<string, unknown> }> = []
  const client = {
    readJson: vi.fn(async (path: string) => {
      if (path === '/users') {
        return { data: users.map((user) => ({ ...user })) }
      }
      if (path === '/roles') {
        return { data: [{ id: 'role-admin', parent: null, policies: [{ policy: { admin_access: true } }] }] }
      }
      return { data: [] }
    }),
    request: vi.fn(async (path: string, options: { body?: string }) => {
      const id = path.replace('/users/', '')
      const body = JSON.parse(options.body ?? '{}') as Record<string, unknown>
      patches.push({ id, body })
      Object.assign(users.find((user) => user.id === id) ?? {}, body)
      return new Response('{}', { status: 200 })
    }),
  } as unknown as DirectusApiClient

  return { patches, service: new AdminUsersService(client, new DirectoryService(client)) }
}

describe('AdminUsersService account changes', () => {
  beforeEach(() => {
    vi.stubEnv('SUPERADMIN_EMAIL', 'root@example.com')
    vi.stubEnv('ADMIN_ALLOWLIST_EMAILS', 'boss@example.com, sleeping@example.com, future@example.com')
  })

  afterEach(() => {
    vi.unstubAllEnvs()
  })

  it.each(['root', 'boss', 'studio'])('refuses a new e-mail address for the locked account %s', async (userId) => {
    const { service, patches } = createService()

    await expect(service.updateUserProfile(userId, profile({ email: 'elsewhere@example.com' })))
      .rejects.toMatchObject({ statusCode: 409, code: 'ROLE_LOCKED' })
    expect(patches).toEqual([])
  })

  it.each([
    ['suspend through the profile', (service: AdminUsersService) =>
      service.updateUserProfile('root', profile({ email: 'root@example.com', status: 'suspended' }))],
    ['set the status', (service: AdminUsersService) => service.updateUserStatus('root', 'suspended')],
    ['toggle the status', (service: AdminUsersService) => service.toggleUserStatus('root')],
    ['archive', (service: AdminUsersService) => service.archiveUser('root')],
    ['bulk archive', (service: AdminUsersService) => service.archiveUsers(['anna', 'root'])],
    ['bulk toggle', (service: AdminUsersService) => service.toggleUsersStatus(['anna', 'root'])],
  ])('keeps the superadmin active and writes nothing: %s', async (_name, change) => {
    const { service, patches } = createService()

    await expect(change(service)).rejects.toMatchObject({ statusCode: 409, code: 'ROLE_LOCKED' })
    expect(patches).toEqual([])
  })

  it('still saves the name of a locked account, whatever the case of its address', async () => {
    const { service, patches } = createService()

    await service.updateUserProfile('root', profile({ email: 'root@example.com', first_name: 'Réka' }))

    expect(patches).toHaveLength(1)
    expect(patches[0]?.body).toMatchObject({ first_name: 'Réka', status: 'active' })
  })

  it('can reactivate a locked account', async () => {
    const { service, patches } = createService()

    await service.updateUserStatus('sleeping', 'active')

    expect(patches).toEqual([{ id: 'sleeping', body: { status: 'active' } }])
  })

  it.each(['root@example.com', ' ROOT@example.com ', 'boss@example.com', 'future@example.com'])(
    'does not hand the configured administrator address "%s" to another account',
    async (email) => {
      const { service, patches } = createService()

      await expect(service.updateUserProfile('anna', profile({ email })))
        .rejects.toMatchObject({ statusCode: 409, code: 'EMAIL_RESERVED' })
      expect(patches).toEqual([])
    },
  )

  it('leaves ordinary accounts editable', async () => {
    const { service, patches } = createService()

    await service.updateUserProfile('anna', profile({ email: 'kiss.anna@example.com' }))
    await service.toggleUsersStatus(['anna', 'bela'])
    await service.archiveUsers(['anna', ' ', 'anna'])

    expect(patches.map(({ id, body }) => [id, body.status])).toEqual([
      ['anna', 'active'],
      ['anna', 'suspended'],
      ['bela', 'active'],
      ['anna', 'archived'],
    ])
    expect(patches[0]?.body.email).toBe('kiss.anna@example.com')
  })

  it('answers 404 for an unknown user before writing anything', async () => {
    const { service, patches } = createService()

    await expect(service.archiveUsers(['anna', 'nobody'])).rejects.toMatchObject({ statusCode: 404 })
    await expect(service.updateUserStatus('nobody', 'active')).rejects.toMatchObject({ statusCode: 404 })
    await expect(service.updateUserStatus(' ', 'active')).rejects.toMatchObject({ statusCode: 400 })
    expect(patches).toEqual([])
  })
})
