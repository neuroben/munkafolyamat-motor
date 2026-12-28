import { describe, expect, it, vi } from 'vitest'
import { AdminUsersService } from '../modules/admin-users/adminUsersService.js'
import type { DirectoryService } from '../modules/directory/directoryService.js'
import type { DirectusApiClient } from '../modules/directus/directusApiClient.js'

const users = [
  { id: 'admin-1', appRole: 'admin', isRoleLocked: false },
  { id: 'user-1', appRole: 'user', isRoleLocked: false },
  { id: 'editor-1', appRole: 'editor', isRoleLocked: false },
  { id: 'root', appRole: 'superadmin', isRoleLocked: true },
  { id: 'allowlisted', appRole: 'admin', isRoleLocked: true },
]

const createService = (auditOk = true) => {
  const requests: Array<{ path: string; method?: string; body: Record<string, unknown> }> = []
  const directusApiClient = {
    request: vi.fn(async (path: string, options: { method?: string; body?: string }) => {
      requests.push({ path, method: options.method, body: JSON.parse(options.body ?? '{}') as Record<string, unknown> })
      return new Response('{}', { status: path.includes('role_change_audit') && !auditOk ? 500 : 200 })
    }),
  }
  const directoryService = {
    listUsers: vi.fn(async () => users),
    invalidateUsersCache: vi.fn(),
  }
  const onUserChanged = vi.fn()

  return {
    requests,
    onUserChanged,
    service: new AdminUsersService(
      directusApiClient as unknown as DirectusApiClient,
      directoryService as unknown as DirectoryService,
      onUserChanged,
    ),
  }
}

describe('AdminUsersService.updateUserRole', () => {
  it('changes the role and records who did it', async () => {
    const { service, requests, onUserChanged } = createService()

    await service.updateUserRole('admin-1', 'user-1', 'editor')

    expect(requests[0]).toEqual({ path: '/users/user-1', method: 'PATCH', body: { app_role: 'editor' } })
    expect(requests[1]).toMatchObject({
      path: '/items/role_change_audit',
      body: { actor_user_id: 'admin-1', target_user_id: 'user-1', previous_role: 'user', new_role: 'editor' },
    })
    expect(onUserChanged).toHaveBeenCalledWith('user-1')
  })

  it('allows promoting an existing user to admin', async () => {
    const { service, requests } = createService()

    await service.updateUserRole('admin-1', 'editor-1', 'admin')

    expect(requests[0]?.body).toEqual({ app_role: 'admin' })
  })

  it.each(['superadmin', 'superuser', '', null, undefined, 1])('rejects the role %s', async (role) => {
    const { service, requests } = createService()

    await expect(service.updateUserRole('admin-1', 'user-1', role)).rejects.toMatchObject({
      statusCode: 400,
      code: 'ROLE_INVALID',
    })
    expect(requests).toHaveLength(0)
  })

  it('refuses a change to the own role, which keeps at least one admin', async () => {
    const { service, requests } = createService()

    await expect(service.updateUserRole('admin-1', 'admin-1', 'user')).rejects.toMatchObject({
      statusCode: 403,
      code: 'OWN_ROLE_LOCKED',
    })
    expect(requests).toHaveLength(0)
  })

  it.each(['root', 'allowlisted'])('refuses a change to the configured administrator %s', async (userId) => {
    const { service, requests } = createService()

    await expect(service.updateUserRole('admin-1', userId, 'user')).rejects.toMatchObject({
      statusCode: 409,
      code: 'ROLE_LOCKED',
    })
    expect(requests).toHaveLength(0)
  })

  it('answers 404 for an unknown user', async () => {
    const { service } = createService()

    await expect(service.updateUserRole('admin-1', 'nobody', 'user')).rejects.toMatchObject({ statusCode: 404 })
  })

  it('writes nothing when the role does not change', async () => {
    const { service, requests } = createService()

    await service.updateUserRole('admin-1', 'editor-1', 'editor')

    expect(requests).toHaveLength(0)
  })

  it('keeps the change when only the audit entry fails', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const { service, requests } = createService(false)

    await expect(service.updateUserRole('admin-1', 'user-1', 'editor')).resolves.toBeUndefined()

    expect(requests[0]?.body).toEqual({ app_role: 'editor' })
    expect(warn).toHaveBeenCalledOnce()
    warn.mockRestore()
  })
})
