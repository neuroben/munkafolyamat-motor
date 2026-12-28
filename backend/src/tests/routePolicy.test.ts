import { describe, expect, it } from 'vitest'
import { DeclarativeRoutePolicyResolver, type ProxyRoutePolicy } from '../modules/proxy/routePolicy.js'

const policies: ProxyRoutePolicy[] = [
  {
    prefix: '/cms',
    label: 'cms',
    targetBaseUrl: 'http://directus:8055',
    authMode: 'none',
    stripPrefixValue: '/cms',
  },
]

describe('DeclarativeRoutePolicyResolver', () => {
  const resolver = new DeclarativeRoutePolicyResolver(policies)

  it('resolves health routes', () => {
    expect(resolver.resolve('/api/healthz', 'GET')).toEqual({ type: 'health' })
  })

  it('resolves redirects', () => {
    expect(resolver.resolve('/cms', 'GET')).toEqual({ type: 'redirect', location: '/cms/' })
  })

  it.each([
    ['/api/directus/users?limit=5', 'GET'],
    ['/api/directus/items/template?fields=user_created.email', 'GET'],
    ['/api/directus/items/instance?limit=5', 'GET'],
    ['/api/directus/server/ping', 'GET'],
    ['/api/directus/files', 'POST'],
    ['/api/directus/items/template', 'POST'],
  ])('has no Directus proxy under /api: %s %s', (url, method) => {
    expect(resolver.resolve(url, method)).toEqual({ type: 'api-not-found' })
  })

  it('resolves template reads and ignores the client query', () => {
    expect(resolver.resolve('/api/templates', 'GET')).toEqual({ type: 'template-list' })
    expect(resolver.resolve('/api/templates?fields=user_created.email', 'GET')).toEqual({ type: 'template-list' })
    expect(resolver.resolve('/api/templates/abc', 'GET')).toEqual({ type: 'template-detail', templateId: 'abc' })
    expect(resolver.resolve('/api/templates/abc/editor', 'GET')).toEqual({ type: 'template-editor', templateId: 'abc' })
  })

  it('keeps the Directus Studio without an admin token', () => {
    expect(resolver.resolve('/cms/server/ping', 'GET')).toEqual({
      type: 'proxy',
      label: 'cms',
      targetBaseUrl: 'http://directus:8055',
      authMode: 'none',
      upstreamPath: '/server/ping',
    })
  })

  it('resolves user avatars by user id', () => {
    expect(resolver.resolve('/api/users/user-1/avatar?v=file-1', 'GET')).toEqual({
      type: 'user-avatar',
      userId: 'user-1',
    })
    expect(resolver.resolve('/api/users/user-1/avatar', 'DELETE')).toEqual({ type: 'api-not-found' })
  })

  it('no longer exposes any file path outside the protected api', () => {
    expect(resolver.resolve('/files', 'GET')).toEqual({ type: 'not-found' })
    expect(resolver.resolve('/files/assets/abc-123', 'GET')).toEqual({ type: 'not-found' })
    expect(resolver.resolve('/files/profilepictures/abc-123/user-photo.png', 'GET')).toEqual({ type: 'not-found' })
  })

  it('resolves workflow api routes before legacy proxy routes', () => {
    expect(resolver.resolve('/api/auth/me', 'GET')).toEqual({ type: 'auth-me' })
    expect(resolver.resolve('/api/auth/config', 'GET')).toEqual({ type: 'auth-config' })
    expect(resolver.resolve('/api/auth/saml/metadata', 'GET')).toEqual({ type: 'saml-metadata' })
    expect(resolver.resolve('/api/auth/saml/login?return=/tasks', 'GET')).toEqual({ type: 'saml-login' })
    expect(resolver.resolve('/api/auth/saml/acs', 'POST')).toEqual({ type: 'saml-acs' })
    expect(resolver.resolve('/api/auth/logout', 'POST')).toEqual({ type: 'auth-logout' })
    expect(resolver.resolve('/api/directory/users', 'GET')).toEqual({ type: 'directory-users' })
    expect(resolver.resolve('/api/directory/tags?type=group', 'GET')).toEqual({ type: 'directory-tags' })
    expect(resolver.resolve('/api/admin/login-audit?page=1', 'GET')).toEqual({ type: 'admin-login-audit-list' })
    expect(resolver.resolve('/api/admin/login-audit/purge', 'POST')).toEqual({ type: 'admin-login-audit-purge' })
    expect(resolver.resolve('/api/admin/settings', 'GET')).toEqual({ type: 'admin-settings' })
    expect(resolver.resolve('/api/admin/settings', 'PATCH')).toEqual({ type: 'admin-settings-update' })
    expect(resolver.resolve('/api/admin/saml-status', 'GET')).toEqual({ type: 'api-not-found' })
    expect(resolver.resolve('/api/admin/sso', 'GET')).toEqual({ type: 'admin-sso-get' })
    expect(resolver.resolve('/api/admin/sso', 'PATCH')).toEqual({ type: 'admin-sso-update' })
    expect(resolver.resolve('/api/admin/sso/idp-preview', 'POST')).toEqual({ type: 'admin-sso-idp-preview' })
    expect(resolver.resolve('/api/admin/sso/sp-keypair', 'POST')).toEqual({ type: 'admin-sso-sp-keypair' })
    expect(resolver.resolve('/api/auth/login', 'POST')).toEqual({ type: 'auth-password-login' })
    expect(resolver.resolve('/api/assignment-presets?templateId=template-1', 'GET')).toEqual({
      type: 'assignment-preset-list',
    })
    expect(resolver.resolve('/api/assignment-presets', 'POST')).toEqual({ type: 'assignment-preset-create' })
    expect(resolver.resolve('/api/assignment-presets/12', 'PATCH')).toEqual({
      type: 'assignment-preset-update',
      presetId: 12,
    })
    expect(resolver.resolve('/api/assignment-presets/12', 'DELETE')).toEqual({
      type: 'assignment-preset-delete',
      presetId: 12,
    })
    expect(resolver.resolve('/api/profile', 'GET')).toEqual({ type: 'profile-get' })
    expect(resolver.resolve('/api/profile', 'PATCH')).toEqual({ type: 'profile-update' })
    expect(resolver.resolve('/api/workflow-instances/mine', 'GET')).toEqual({ type: 'workflow-instance-list' })
    expect(resolver.resolve('/api/workflow-instances/form-1', 'GET')).toEqual({
      type: 'workflow-instance-view',
      instanceId: 'form-1',
    })
    expect(resolver.resolve('/api/workflow-instances/form-1/fields/attachments/files', 'POST')).toEqual({
      type: 'workflow-instance-files-upload',
      instanceId: 'form-1',
      fieldKey: 'attachments',
    })
    expect(
      resolver.resolve('/api/workflow-instances/form-1/fields/attachments/files/file-7/example.pdf', 'GET'),
    ).toEqual({
      type: 'workflow-instance-file-download',
      instanceId: 'form-1',
      fieldKey: 'attachments',
      fileId: 'file-7',
    })
    expect(resolver.resolve('/api/workflow-instances/form-1/fields/attachments/files/file-7', 'DELETE')).toEqual({
      type: 'workflow-instance-file-delete',
      instanceId: 'form-1',
      fieldKey: 'attachments',
      fileId: 'file-7',
    })
    expect(resolver.resolve('/api/workflow-instances/form-1/draft', 'PATCH')).toEqual({
      type: 'workflow-instance-draft',
      instanceId: 'form-1',
    })
    expect(resolver.resolve('/api/workflow-instances/form-1/transitions/approve', 'POST')).toEqual({
      type: 'workflow-instance-transition',
      instanceId: 'form-1',
      action: 'approve',
    })
    expect(resolver.resolve('/api/workflow-instances/form-1/comments', 'GET')).toEqual({
      type: 'workflow-instance-comments-list',
      instanceId: 'form-1',
    })
    expect(resolver.resolve('/api/workflow-instances/form-1/comments', 'POST')).toEqual({
      type: 'workflow-instance-comment-create',
      instanceId: 'form-1',
    })
    expect(resolver.resolve('/api/templates/template-1/publish', 'POST')).toEqual({
      type: 'template-version-publish',
      templateId: 'template-1',
    })
    expect(resolver.resolve('/api/templates', 'POST')).toEqual({ type: 'template-create' })
  })

  it('returns api-not-found for unsupported api routes', () => {
    expect(resolver.resolve('/api/unknown', 'GET')).toEqual({ type: 'api-not-found' })
  })
})
