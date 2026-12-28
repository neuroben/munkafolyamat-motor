import { stripPrefix } from '../../shared/url.js'

export type ProxyAuthMode = 'none' | 'admin'

export interface ProxyRoutePolicy {
  prefix: string
  label: string
  targetBaseUrl: string
  authMode: ProxyAuthMode
  stripPrefixValue: string
}

export type RouteMatch =
  | { type: 'health' }
  | { type: 'redirect'; location: string }
  | { type: 'auth-me' }
  | { type: 'auth-config' }
  | { type: 'auth-session' }
  | { type: 'auth-logout' }
  | { type: 'auth-password-login' }
  | { type: 'saml-metadata' }
  | { type: 'saml-login' }
  | { type: 'saml-acs' }
  | { type: 'directory-users' }
  | { type: 'directory-tags' }
  | { type: 'admin-tag-types' }
  | { type: 'admin-users-list' }
  | { type: 'admin-user-view'; userId: string }
  | { type: 'admin-user-profile-update'; userId: string }
  | { type: 'admin-user-role-update'; userId: string }
  | { type: 'admin-user-status-update'; userId: string }
  | { type: 'admin-user-status-toggle'; userId: string }
  | { type: 'admin-user-archive'; userId: string }
  | { type: 'admin-user-avatar-delete'; userId: string }
  | { type: 'admin-user-activity'; userId: string }
  | { type: 'admin-user-tag-assignments'; userId: string; tagTypeKey: string }
  | { type: 'admin-users-bulk-tag-assign' }
  | { type: 'admin-users-bulk-archive' }
  | { type: 'admin-users-bulk-status-toggle' }
  | { type: 'admin-tag-entities'; tagTypeKey: string }
  | { type: 'admin-tag-entity-create'; tagTypeKey: string }
  | { type: 'admin-tag-entity-update'; tagTypeKey: string; tagId: string }
  | { type: 'admin-tag-entity-delete'; tagTypeKey: string; tagId: string }
  | { type: 'admin-login-audit-list' }
  | { type: 'admin-login-audit-purge' }
  | { type: 'admin-settings' }
  | { type: 'admin-settings-update' }
  | { type: 'admin-sso-get' }
  | { type: 'admin-sso-update' }
  | { type: 'admin-sso-idp-preview' }
  | { type: 'admin-sso-sp-keypair' }
  | { type: 'assignment-preset-list' }
  | { type: 'assignment-preset-create' }
  | { type: 'assignment-preset-update'; presetId: number }
  | { type: 'assignment-preset-delete'; presetId: number }
  | { type: 'profile-get' }
  | { type: 'profile-update' }
  | { type: 'workflow-instance-list' }
  | { type: 'workflow-instance-create' }
  | { type: 'workflow-instance-view'; instanceId: string }
  | { type: 'workflow-instance-print'; instanceId: string }
  | { type: 'workflow-instance-draft'; instanceId: string }
  | { type: 'workflow-instance-transition'; instanceId: string; action: string }
  | { type: 'workflow-instance-comments-list'; instanceId: string }
  | { type: 'workflow-instance-comment-create'; instanceId: string }
  | { type: 'workflow-instance-files-upload'; instanceId: string; fieldKey: string }
  | { type: 'workflow-instance-file-delete'; instanceId: string; fieldKey: string; fileId: string }
  | { type: 'workflow-instance-file-download'; instanceId: string; fieldKey: string; fileId: string }
  | { type: 'template-list' }
  | { type: 'template-detail'; templateId: string }
  | { type: 'template-editor'; templateId: string }
  | { type: 'template-create' }
  | { type: 'template-version-publish'; templateId: string }
  | { type: 'proxy'; label: string; targetBaseUrl: string; authMode: ProxyAuthMode; upstreamPath: string }
  | { type: 'user-avatar'; userId: string }
  | { type: 'avatar-upload'; userId: string }
  | { type: 'api-not-found' }
  | { type: 'not-found' }

export interface RoutePolicyResolver {
  resolve(requestUrl: string, method: string): RouteMatch
}

const createRedirect = (location: string): RouteMatch => ({ type: 'redirect', location })

export class DeclarativeRoutePolicyResolver implements RoutePolicyResolver {
  constructor(private readonly proxyPolicies: ProxyRoutePolicy[]) {}

  resolve(requestUrl: string, method: string): RouteMatch {
    const parsedUrl = new URL(requestUrl, 'http://internal.local')
    const { pathname } = parsedUrl

    if (
      pathname === '/health' ||
      pathname === '/healthz' ||
      pathname === '/api/health' ||
      pathname === '/api/healthz'
    ) {
      return { type: 'health' }
    }

    if (pathname === '/cms') {
      return createRedirect('/cms/')
    }

    if (pathname === '/directus') {
      return createRedirect('/directus/')
    }

    if (method.toUpperCase() === 'POST') {
      if (pathname === '/api/admin/users/bulk/tag-assign') {
        return { type: 'admin-users-bulk-tag-assign' }
      }

      if (pathname === '/api/admin/login-audit/purge') {
        return { type: 'admin-login-audit-purge' }
      }

      if (pathname === '/api/auth/logout') {
        return { type: 'auth-logout' }
      }

      if (pathname === '/api/auth/login') {
        return { type: 'auth-password-login' }
      }

      if (pathname === '/api/admin/sso/idp-preview') {
        return { type: 'admin-sso-idp-preview' }
      }

      if (pathname === '/api/admin/sso/sp-keypair') {
        return { type: 'admin-sso-sp-keypair' }
      }

      if (pathname === '/api/auth/saml/acs') {
        return { type: 'saml-acs' }
      }

      const workflowFilesUploadMatch = pathname.match(/^\/api\/workflow-instances\/([^/]+)\/fields\/([^/]+)\/files\/?$/)
      if (workflowFilesUploadMatch) {
        return {
          type: 'workflow-instance-files-upload',
          instanceId: decodeURIComponent(workflowFilesUploadMatch[1] ?? ''),
          fieldKey: decodeURIComponent(workflowFilesUploadMatch[2] ?? ''),
        }
      }

      if (pathname === '/api/workflow-instances') {
        return { type: 'workflow-instance-create' }
      }

      if (pathname === '/api/assignment-presets') {
        return { type: 'assignment-preset-create' }
      }

      if (pathname === '/api/templates') {
        return { type: 'template-create' }
      }

      const templatePublishMatch = pathname.match(/^\/api\/templates\/([^/]+)\/publish\/?$/)
      if (templatePublishMatch) {
        return { type: 'template-version-publish', templateId: decodeURIComponent(templatePublishMatch[1] ?? '') }
      }

      const avatarUploadMatch = pathname.match(/^\/api\/admin\/users\/([^/]+)\/avatar\/?$/)
      if (avatarUploadMatch) {
        return {
          type: 'avatar-upload',
          userId: decodeURIComponent(avatarUploadMatch[1] ?? ''),
        }
      }

      const tagEntityCreateMatch = pathname.match(/^\/api\/admin\/tags\/([^/]+)\/?$/)
      if (tagEntityCreateMatch) {
        return {
          type: 'admin-tag-entity-create',
          tagTypeKey: decodeURIComponent(tagEntityCreateMatch[1] ?? ''),
        }
      }

      const transitionMatch = pathname.match(/^\/api\/workflow-instances\/([^/]+)\/transitions\/([^/]+)\/?$/)
      if (transitionMatch) {
        return {
          type: 'workflow-instance-transition',
          instanceId: decodeURIComponent(transitionMatch[1] ?? ''),
          action: decodeURIComponent(transitionMatch[2] ?? ''),
        }
      }

      const commentCreateMatch = pathname.match(/^\/api\/workflow-instances\/([^/]+)\/comments\/?$/)
      if (commentCreateMatch) {
        return {
          type: 'workflow-instance-comment-create',
          instanceId: decodeURIComponent(commentCreateMatch[1] ?? ''),
        }
      }
    }

    if (method.toUpperCase() === 'GET') {
      if (pathname === '/api/assignment-presets') {
        return { type: 'assignment-preset-list' }
      }

      if (pathname === '/api/profile') {
        return { type: 'profile-get' }
      }

      if (pathname === '/api/templates') {
        return { type: 'template-list' }
      }

      const templateEditorMatch = pathname.match(/^\/api\/templates\/([^/]+)\/editor\/?$/)
      if (templateEditorMatch) {
        return { type: 'template-editor', templateId: decodeURIComponent(templateEditorMatch[1] ?? '') }
      }

      const templateDetailMatch = pathname.match(/^\/api\/templates\/([^/]+)\/?$/)
      if (templateDetailMatch) {
        return { type: 'template-detail', templateId: decodeURIComponent(templateDetailMatch[1] ?? '') }
      }

      if (pathname === '/api/admin/tag-types') {
        return { type: 'admin-tag-types' }
      }

      if (pathname === '/api/admin/login-audit') {
        return { type: 'admin-login-audit-list' }
      }

      if (pathname === '/api/admin/settings') {
        return { type: 'admin-settings' }
      }

      if (pathname === '/api/admin/sso') {
        return { type: 'admin-sso-get' }
      }

      if (pathname === '/api/admin/users') {
        return { type: 'admin-users-list' }
      }

      const adminUserActivityMatch = pathname.match(/^\/api\/admin\/users\/([^/]+)\/activity\/?$/)
      if (adminUserActivityMatch) {
        return {
          type: 'admin-user-activity',
          userId: decodeURIComponent(adminUserActivityMatch[1] ?? ''),
        }
      }

      const adminUserViewMatch = pathname.match(/^\/api\/admin\/users\/([^/]+)\/?$/)
      if (adminUserViewMatch) {
        return {
          type: 'admin-user-view',
          userId: decodeURIComponent(adminUserViewMatch[1] ?? ''),
        }
      }

      const tagEntityListMatch = pathname.match(/^\/api\/admin\/tags\/([^/]+)\/?$/)
      if (tagEntityListMatch) {
        return {
          type: 'admin-tag-entities',
          tagTypeKey: decodeURIComponent(tagEntityListMatch[1] ?? ''),
        }
      }

      if (pathname === '/api/auth/me') {
        return { type: 'auth-me' }
      }

      if (pathname === '/api/auth/config') {
        return { type: 'auth-config' }
      }

      if (pathname === '/api/auth/saml/metadata') {
        return { type: 'saml-metadata' }
      }

      if (pathname === '/api/auth/saml/login') {
        return { type: 'saml-login' }
      }

      if (pathname === '/api/directory/users') {
        return { type: 'directory-users' }
      }

      if (pathname === '/api/directory/tags') {
        return { type: 'directory-tags' }
      }

      if (pathname === '/api/workflow-instances/mine') {
        return { type: 'workflow-instance-list' }
      }

      const userAvatarMatch = pathname.match(/^\/api\/users\/([^/]+)\/avatar\/?$/)
      if (userAvatarMatch) {
        return {
          type: 'user-avatar',
          userId: decodeURIComponent(userAvatarMatch[1] ?? ''),
        }
      }

      const workflowFileDownloadMatch = pathname.match(
        /^\/api\/workflow-instances\/([^/]+)\/fields\/([^/]+)\/files\/([^/]+)(?:\/[^/]+)?\/?$/,
      )
      if (workflowFileDownloadMatch) {
        return {
          type: 'workflow-instance-file-download',
          instanceId: decodeURIComponent(workflowFileDownloadMatch[1] ?? ''),
          fieldKey: decodeURIComponent(workflowFileDownloadMatch[2] ?? ''),
          fileId: decodeURIComponent(workflowFileDownloadMatch[3] ?? ''),
        }
      }

      const commentsListMatch = pathname.match(/^\/api\/workflow-instances\/([^/]+)\/comments\/?$/)
      if (commentsListMatch) {
        return {
          type: 'workflow-instance-comments-list',
          instanceId: decodeURIComponent(commentsListMatch[1] ?? ''),
        }
      }

      const printMatch = pathname.match(/^\/api\/workflow-instances\/([^/]+)\/print\/?$/)
      if (printMatch) {
        return {
          type: 'workflow-instance-print',
          instanceId: decodeURIComponent(printMatch[1] ?? ''),
        }
      }

      const instanceViewMatch = pathname.match(/^\/api\/workflow-instances\/([^/]+)\/?$/)
      if (instanceViewMatch) {
        return {
          type: 'workflow-instance-view',
          instanceId: decodeURIComponent(instanceViewMatch[1] ?? ''),
        }
      }
    }

    if (method.toUpperCase() === 'DELETE' && pathname === '/api/auth/session') {
      return { type: 'auth-session' }
    }

    if (method.toUpperCase() === 'DELETE') {
      const presetDeleteMatch = pathname.match(/^\/api\/assignment-presets\/([^/]+)\/?$/)
      if (presetDeleteMatch) {
        return {
          type: 'assignment-preset-delete',
          presetId: Number(presetDeleteMatch[1]),
        }
      }

      const workflowFileDeleteMatch = pathname.match(/^\/api\/workflow-instances\/([^/]+)\/fields\/([^/]+)\/files\/([^/]+)\/?$/)
      if (workflowFileDeleteMatch) {
        return {
          type: 'workflow-instance-file-delete',
          instanceId: decodeURIComponent(workflowFileDeleteMatch[1] ?? ''),
          fieldKey: decodeURIComponent(workflowFileDeleteMatch[2] ?? ''),
          fileId: decodeURIComponent(workflowFileDeleteMatch[3] ?? ''),
        }
      }

      const adminUserAvatarDeleteMatch = pathname.match(/^\/api\/admin\/users\/([^/]+)\/avatar\/?$/)
      if (adminUserAvatarDeleteMatch) {
        return {
          type: 'admin-user-avatar-delete',
          userId: decodeURIComponent(adminUserAvatarDeleteMatch[1] ?? ''),
        }
      }

      const tagEntityDeleteMatch = pathname.match(/^\/api\/admin\/tags\/([^/]+)\/([^/]+)\/?$/)
      if (tagEntityDeleteMatch) {
        return {
          type: 'admin-tag-entity-delete',
          tagTypeKey: decodeURIComponent(tagEntityDeleteMatch[1] ?? ''),
          tagId: decodeURIComponent(tagEntityDeleteMatch[2] ?? ''),
        }
      }
    }

    if (method.toUpperCase() === 'PATCH') {
      if (pathname === '/api/profile') {
        return { type: 'profile-update' }
      }

      const presetUpdateMatch = pathname.match(/^\/api\/assignment-presets\/([^/]+)\/?$/)
      if (presetUpdateMatch) {
        return {
          type: 'assignment-preset-update',
          presetId: Number(presetUpdateMatch[1]),
        }
      }

      if (pathname === '/api/admin/users/bulk/archive') {
        return { type: 'admin-users-bulk-archive' }
      }

      if (pathname === '/api/admin/settings') {
        return { type: 'admin-settings-update' }
      }

      if (pathname === '/api/admin/sso') {
        return { type: 'admin-sso-update' }
      }

      if (pathname === '/api/admin/users/bulk/status-toggle') {
        return { type: 'admin-users-bulk-status-toggle' }
      }

      const adminUserProfileMatch = pathname.match(/^\/api\/admin\/users\/([^/]+)\/profile\/?$/)
      if (adminUserProfileMatch) {
        return {
          type: 'admin-user-profile-update',
          userId: decodeURIComponent(adminUserProfileMatch[1] ?? ''),
        }
      }

      const adminUserRoleMatch = pathname.match(/^\/api\/admin\/users\/([^/]+)\/role\/?$/)
      if (adminUserRoleMatch) {
        return {
          type: 'admin-user-role-update',
          userId: decodeURIComponent(adminUserRoleMatch[1] ?? ''),
        }
      }

      const adminUserStatusMatch = pathname.match(/^\/api\/admin\/users\/([^/]+)\/status\/?$/)
      if (adminUserStatusMatch) {
        return {
          type: 'admin-user-status-update',
          userId: decodeURIComponent(adminUserStatusMatch[1] ?? ''),
        }
      }

      const adminUserToggleMatch = pathname.match(/^\/api\/admin\/users\/([^/]+)\/status-toggle\/?$/)
      if (adminUserToggleMatch) {
        return {
          type: 'admin-user-status-toggle',
          userId: decodeURIComponent(adminUserToggleMatch[1] ?? ''),
        }
      }

      const adminUserArchiveMatch = pathname.match(/^\/api\/admin\/users\/([^/]+)\/archive\/?$/)
      if (adminUserArchiveMatch) {
        return {
          type: 'admin-user-archive',
          userId: decodeURIComponent(adminUserArchiveMatch[1] ?? ''),
        }
      }

      const adminUserTagsMatch = pathname.match(/^\/api\/admin\/users\/([^/]+)\/tags\/([^/]+)\/?$/)
      if (adminUserTagsMatch) {
        return {
          type: 'admin-user-tag-assignments',
          userId: decodeURIComponent(adminUserTagsMatch[1] ?? ''),
          tagTypeKey: decodeURIComponent(adminUserTagsMatch[2] ?? ''),
        }
      }

      const tagEntityUpdateMatch = pathname.match(/^\/api\/admin\/tags\/([^/]+)\/([^/]+)\/?$/)
      if (tagEntityUpdateMatch) {
        return {
          type: 'admin-tag-entity-update',
          tagTypeKey: decodeURIComponent(tagEntityUpdateMatch[1] ?? ''),
          tagId: decodeURIComponent(tagEntityUpdateMatch[2] ?? ''),
        }
      }

      const draftMatch = pathname.match(/^\/api\/workflow-instances\/([^/]+)\/draft\/?$/)
      if (draftMatch) {
        return {
          type: 'workflow-instance-draft',
          instanceId: decodeURIComponent(draftMatch[1] ?? ''),
        }
      }
    }

    const matchingPolicy = this.proxyPolicies.find(
      (policy) => pathname === policy.prefix || pathname.startsWith(`${policy.prefix}/`),
    )

    if (matchingPolicy) {
      return {
        type: 'proxy',
        label: matchingPolicy.label,
        targetBaseUrl: matchingPolicy.targetBaseUrl,
        authMode: matchingPolicy.authMode,
        upstreamPath: stripPrefix(requestUrl, matchingPolicy.stripPrefixValue),
      }
    }

    if (pathname === '/api' || pathname.startsWith('/api/')) {
      return { type: 'api-not-found' }
    }

    return { type: 'not-found' }
  }
}
