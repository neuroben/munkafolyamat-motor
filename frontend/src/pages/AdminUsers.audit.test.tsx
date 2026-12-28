// @vitest-environment jsdom
import { screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { getAdminSettings, getLoginAuditPage } from '../api/adminSecurity'
import { createTestUser, renderWithRouter } from '../test/renderWithRouter'
import type { Capability } from '../types'
import AdminUsers from './AdminUsers'

vi.mock('../api/adminUsers', async (importOriginal) => ({
  ...await importOriginal<typeof import('../api/adminUsers')>(),
  getAdminTagTypes: vi.fn(async () => []),
  getAdminUsersPage: vi.fn(async () => ({ items: [], total: 0, page: 1, perPage: 20 })),
}))
vi.mock('../api/adminSecurity', async (importOriginal) => ({
  ...await importOriginal<typeof import('../api/adminSecurity')>(),
  getLoginAuditPage: vi.fn(async () => ({ items: [], total: 0, page: 1, perPage: 20 })),
  getAdminSettings: vi.fn(async () => []),
}))

beforeEach(() => { vi.clearAllMocks() })
const adminCapabilities: Capability[] = ['templates:edit', 'users:manage', 'settings:manage']
const renderAdmin = (section: string, capabilities = adminCapabilities) => renderWithRouter([
  { path: '/admin/users', element: <AdminUsers /> },
], { initialEntries: [`/admin/users?section=${section}`], user: createTestUser(), capabilities })

describe('login audit visibility', () => {
  it('does not offer the login audit menu to an administrator', async () => {
    renderAdmin('users')
    await screen.findByRole('button', { name: 'admin.usersSection' })
    expect(screen.queryByRole('button', { name: 'admin.loginAuditSection' })).not.toBeInTheDocument()
    expect(getLoginAuditPage).not.toHaveBeenCalled()
    expect(getAdminSettings).not.toHaveBeenCalled()
  })

  it.each(['login-audit', 'saml'])('does not mount the audit section through a direct %s URL', async (section) => {
    renderAdmin(section)
    expect(await screen.findByRole('alert')).toHaveTextContent('capability.deniedTitle')
    expect(getLoginAuditPage).not.toHaveBeenCalled()
    expect(getAdminSettings).not.toHaveBeenCalled()
  })

  it('allows a superadmin to open the audit and its settings', async () => {
    renderAdmin('login-audit', [...adminCapabilities, 'sso:manage', 'login-audit:manage'])
    expect(await screen.findByRole('button', { name: 'admin.loginAuditSection' })).toBeInTheDocument()
    await waitFor(() => expect(getLoginAuditPage).toHaveBeenCalled())
    expect(getAdminSettings).toHaveBeenCalled()
    expect(screen.queryByText('capability.deniedTitle')).not.toBeInTheDocument()
  })
})
