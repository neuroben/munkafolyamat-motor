import { describe, expect, it, vi } from 'vitest'
import type { FastifyInstance } from 'fastify'
import { buildApp } from '../app/buildApp.js'
import type { AppConfig } from '../shared/config.js'
import type { AvatarService } from '../modules/admin-users/avatarService.js'
import type { AdminAuditService } from '../modules/admin-users/adminAuditService.js'
import type { AdminUsersService } from '../modules/admin-users/adminUsersService.js'
import type { AppRole } from '../modules/auth-core/authorization.js'
import { AppError } from '../shared/errors.js'
import { SessionCookieService } from '../modules/auth-core/sessionCookieService.js'
import type { AuthContextResolver } from '../modules/auth-core/types.js'
import type { DirectoryService } from '../modules/directory/directoryService.js'
import { DirectusUsersClient } from '../modules/directus/directusUsersClient.js'
import { DirectusApiClient } from '../modules/directus/directusApiClient.js'
import { AssignmentPresetService } from '../modules/assignments/assignmentPresetService.js'
import { CommentService } from '../modules/comments/commentService.js'
import { UserProfileService } from '../modules/profile/userProfileService.js'
import type { ProxyService } from '../modules/proxy/proxyService.js'
import { DeclarativeRoutePolicyResolver } from '../modules/proxy/routePolicy.js'
import { MemoryLoginAttemptLimiter } from '../modules/auth-core/loginAttemptLimiter.js'
import { PasswordLoginService } from '../modules/auth-core/passwordLoginService.js'
import type { SamlService } from '../modules/saml/samlService.js'
import type { LoginAuditService } from '../modules/saml/loginAuditService.js'
import type { AppSettingsService } from '../modules/settings/appSettingsService.js'
import type { SsoConfigService } from '../modules/saml/ssoConfigService.js'
import type { DirectusTokenProvider } from '../modules/directus/directusTokenProvider.js'
import type { WorkflowFileService } from '../modules/workflow/workflowFileService.js'
import type { TemplateReadService } from '../modules/workflow/templateReadService.js'
import { WorkflowInstanceService } from '../modules/workflow/workflowInstanceService.js'

const testConfig: AppConfig = {
  port: 8080,
  directusUrl: 'http://directus:8055',
  filesUpstream: 'http://files:8055',
  directusToken: '',
  directusAdminEmail: '',
  directusAdminPassword: '',
  superadminEmail: 'root@example.com',
  superadminPassword: 'correct horse battery staple',
  corsOrigins: ['http://localhost:5173'],
  redisUrl: 'redis://cache:6379',
  sessionCookieName: 'formworkflow_session',
  sessionTtlSeconds: 3600,
  sessionCookieSecure: false,
  sessionCookieSameSite: 'lax',
  sessionCookiePath: '/',
  profilePictureFolderName: 'profilepictures',
  sessionCookieDomain: '',
  loginAuditRetentionDaysDefault: 365,
}

const authenticatedResolver: AuthContextResolver = {
  resolveFromRequest: vi.fn(async () => ({
    resolution: 'authenticated' as const,
    sessionId: 'session-1',
    session: {
      sessionId: 'session-1',
      userId: 'user-1',
      createdAt: new Date().toISOString(),
      expiresAt: new Date().toISOString(),
    },
  })),
  clearSession: vi.fn(async () => {}),
}

const createApp = async (overrides?: {
  authContextResolver?: AuthContextResolver
  proxyService?: Pick<ProxyService, 'proxyRequest'>
  workflowFileService?: Pick<WorkflowFileService, 'uploadFilesToField' | 'authorizeFileDownload'>
    & Partial<Pick<WorkflowFileService, 'discardStagedFile'>>
  workflowInstanceService?: Partial<Pick<WorkflowInstanceService, 'saveDraft' | 'transitionInstance'>>
  getUserAvatarFileId?: DirectusUsersClient['getUserAvatarFileId']
  role?: AppRole
}): Promise<FastifyInstance> => {
  const proxyService: Pick<ProxyService, 'proxyRequest'> = overrides?.proxyService ?? {
    proxyRequest: vi.fn(async (_request, reply, route, options) => {
      Object.entries(options?.responseHeaders ?? {}).forEach(([name, value]) => {
        reply.header(name, value)
      })

      await reply.code(200).send({
        proxied: true,
        label: route.label,
        path: route.upstreamPath,
      })
    }),
  }

  const avatarService: Pick<AvatarService, 'uploadUserAvatar'> = {
    uploadUserAvatar: vi.fn(async () => ({
      fileId: 'file-1',
      filenameDownload: 'avatar.png',
      assetUrl: '/api/users/user-1/avatar?v=file-1',
    })),
  }

  const authContextResolver: AuthContextResolver = overrides?.authContextResolver ?? {
    resolveFromRequest: vi.fn(async () => ({
      resolution: 'anonymous' as const,
      sessionId: null,
      session: null,
    })),
    clearSession: vi.fn(async () => {}),
  }

  const directusTokenProvider: DirectusTokenProvider = {
    getAdminAuthorizationHeader: vi.fn(async () => null),
    invalidate: vi.fn(() => {}),
  }

  const sessionCookieService = {
    issueUserSession: vi.fn(async () => ({
      session: {
        sessionId: 'session-1',
        userId: 'user-1',
        createdAt: new Date().toISOString(),
        expiresAt: new Date().toISOString(),
      },
      setCookieHeader: 'formworkflow_session=session-1; Path=/; HttpOnly',
    })),
    clearSession: vi.fn(async () => 'formworkflow_session=; Path=/; Max-Age=0'),
    buildClearCookie: vi.fn(() => 'formworkflow_session=; Path=/; Max-Age=0'),
  } satisfies Pick<SessionCookieService, 'issueUserSession' | 'clearSession' | 'buildClearCookie'>

  const directusUsersClient = {
    getUserAvatarFileId: overrides?.getUserAvatarFileId ?? vi.fn(async () => 'avatar-file-1'),
  } satisfies Pick<DirectusUsersClient, 'getUserAvatarFileId'>

  const directoryService = {
    listUsers: vi.fn(async () => [
      {
        id: 'user-1',
        firstName: 'Test',
        lastName: 'User',
        name: 'Test User',
        email: 'test@example.com',
        title: 'Employee',
        role: 'Employee',
        status: 'active',
        isActive: true,
        appRole: 'user' as const,
        isAdmin: false,
        isRoleLocked: false,
        department: 'General',
        avatarFileId: '',
        avatarFilenameDownload: '',
        avatarUrl: '',
        workflowGroups: [],
        workflowDepartments: [],
        workflowProjects: [],
      },
    ]),
    listTags: vi.fn(async () => [
      { id: 'group-1', name: 'Group', slug: 'group', description: '', is_active: true },
    ]),
    getUserRole: vi.fn(async () => overrides?.role ?? 'user'),
    isUserAdmin: vi.fn(async () => overrides?.role === 'admin' || overrides?.role === 'superadmin'),
  } satisfies Pick<DirectoryService, 'listUsers' | 'listTags' | 'getUserRole' | 'isUserAdmin'>

  const workflowInstanceService = {
    listAccessibleInstancesForUser: vi.fn(async () => ({ data: [], total: 0, limit: 50, offset: 0 })),
    createInstance: vi.fn(async () => ({ id: 'instance-1' })),
    getAccessibleInstanceView: vi.fn(async () => ({
      instance: {},
      template: { id: 'template-1', title: 'Template', description: '' },
      rawSchemaVersion: { id: 'version-1', versionNumber: 1 },
      draftPayload: {
        roles: [],
        schema_json: {},
        ui_schema_json: {},
        states: [],
      },
      formData: {},
      accessContext: {
        currentStepIndex: 0,
        assignedRoles: [],
        effectiveRoles: [],
        activeRoleName: '',
        activeRoleNames: [],
        stateOwnerRoleNames: [],
        completionPolicy: null,
        approvedRoleNames: [],
        pendingRoleNames: [],
        permissionMap: {},
        writableFieldKeys: [],
        visibleFieldKeys: [],
        canOpenForm: true,
        noAccessReason: null,
        isCreator: false,
        isAssignedToCurrentStep: false,
        canSaveDraft: false,
        canStart: false,
        canTransition: false,
      },
      schemaForRender: {},
      uiSchemaForRender: {},
      changedSinceSeen: { seenAt: null, fields: [] },
    })),
    saveDraft: vi.fn(async () => ({
      instance: {},
      template: { id: 'template-1', title: 'Template', description: '' },
      rawSchemaVersion: { id: 'version-1', versionNumber: 1 },
      draftPayload: {
        roles: [],
        schema_json: {},
        ui_schema_json: {},
        states: [],
      },
      formData: {},
      accessContext: {
        currentStepIndex: 0,
        assignedRoles: [],
        effectiveRoles: [],
        activeRoleName: '',
        activeRoleNames: [],
        stateOwnerRoleNames: [],
        completionPolicy: null,
        approvedRoleNames: [],
        pendingRoleNames: [],
        permissionMap: {},
        writableFieldKeys: [],
        visibleFieldKeys: [],
        canOpenForm: true,
        noAccessReason: null,
        isCreator: false,
        isAssignedToCurrentStep: false,
        canSaveDraft: false,
        canStart: false,
        canTransition: false,
      },
      schemaForRender: {},
      uiSchemaForRender: {},
      changedSinceSeen: { seenAt: null, fields: [] },
    })),
    transitionInstance: vi.fn(async () => ({
      instance: {},
      template: { id: 'template-1', title: 'Template', description: '' },
      rawSchemaVersion: { id: 'version-1', versionNumber: 1 },
      draftPayload: {
        roles: [],
        schema_json: {},
        ui_schema_json: {},
        states: [],
      },
      formData: {},
      accessContext: {
        currentStepIndex: 0,
        assignedRoles: [],
        effectiveRoles: [],
        activeRoleName: '',
        activeRoleNames: [],
        stateOwnerRoleNames: [],
        completionPolicy: null,
        approvedRoleNames: [],
        pendingRoleNames: [],
        permissionMap: {},
        writableFieldKeys: [],
        visibleFieldKeys: [],
        canOpenForm: true,
        noAccessReason: null,
        isCreator: false,
        isAssignedToCurrentStep: false,
        canSaveDraft: false,
        canStart: false,
        canTransition: false,
      },
      schemaForRender: {},
      uiSchemaForRender: {},
      changedSinceSeen: { seenAt: null, fields: [] },
    })),
  } satisfies Pick<
    WorkflowInstanceService,
    'listAccessibleInstancesForUser' | 'createInstance' | 'getAccessibleInstanceView' | 'saveDraft' | 'transitionInstance'
  >

  const workflowFileService = overrides?.workflowFileService ?? {
    uploadFilesToField: vi.fn(async () => ({ files: [] })),
    discardStagedFile: vi.fn(async () => {}),
    authorizeFileDownload: vi.fn(async () => ({
      upstreamPath: '/assets/file-1/example.pdf?download',
    })),
  } satisfies Pick<WorkflowFileService, 'uploadFilesToField' | 'discardStagedFile' | 'authorizeFileDownload'>

  const adminUsersService = {
    listTagTypes: vi.fn(() => []),
    listUsers: vi.fn(async () => ({
      items: [],
      total: 0,
      page: 1,
      perPage: 20,
    })),
    getUserById: vi.fn(async () => {
      throw new AppError(404, 'USER_NOT_FOUND', 'The requested user was not found.')
    }),
    updateUserProfile: vi.fn(async () => {}),
    updateUserRole: vi.fn(async () => {}),
    updateUserStatus: vi.fn(async () => {}),
    toggleUserStatus: vi.fn(async () => {}),
    archiveUser: vi.fn(async () => {}),
    archiveUsers: vi.fn(async () => {}),
    toggleUsersStatus: vi.fn(async () => {}),
    deleteUserAvatar: vi.fn(async () => {}),
    listTagEntities: vi.fn(async () => []),
    createTagEntity: vi.fn(async () => ({
      id: 'tag-1',
      tagTypeKey: 'group',
      name: 'Tag',
      slug: 'tag',
      description: '',
      isActive: true,
      memberCount: 0,
    })),
    updateTagEntity: vi.fn(async () => ({
      id: 'tag-1',
      tagTypeKey: 'group',
      name: 'Tag',
      slug: 'tag',
      description: '',
      isActive: true,
      memberCount: 0,
    })),
    archiveTagEntity: vi.fn(async () => {}),
    setUserTagAssignments: vi.fn(async () => {}),
    assignTagsToUsers: vi.fn(async () => {}),
    updateTagsForUsers: vi.fn(async () => {}),
  } as unknown as AdminUsersService

  const adminAuditService = {
    listRowsForUser: vi.fn(async () => ({
      items: [],
      total: 0,
      page: 1,
      perPage: 10,
    })),
  } as unknown as AdminAuditService

  return buildApp({
    config: testConfig,
    // Keep the route tests self-contained; missing dependencies would initialize real Redis services.
    assignmentPresetService: new AssignmentPresetService(new DirectusApiClient(testConfig.directusUrl, directusTokenProvider)),
    commentService: new CommentService(new DirectusApiClient(testConfig.directusUrl, directusTokenProvider), workflowInstanceService as unknown as WorkflowInstanceService),
    userProfileService: new UserProfileService(new DirectusApiClient(testConfig.directusUrl, directusTokenProvider)),
    authContextResolver,
    routePolicyResolver: new DeclarativeRoutePolicyResolver([
      {
        prefix: '/cms',
        label: 'cms',
        targetBaseUrl: testConfig.directusUrl,
        authMode: 'none',
        stripPrefixValue: '/cms',
      },
    ]),
    proxyService: proxyService as ProxyService,
    avatarService: avatarService as AvatarService,
    adminUsersService,
    adminAuditService,
    directoryService: directoryService as unknown as DirectoryService,
    sessionCookieService: sessionCookieService as unknown as SessionCookieService,
    directusUsersClient: directusUsersClient as unknown as DirectusUsersClient,
    workflowInstanceService: { ...workflowInstanceService, ...overrides?.workflowInstanceService } as unknown as WorkflowInstanceService,
    workflowFileService: workflowFileService as unknown as WorkflowFileService,
    templateReadService: {
      listTemplates: vi.fn(async () => ({ data: [], total: 0, page: 1, perPage: 20 })),
      getTemplate: vi.fn(async () => ({ id: 'template-1', permission_schema_visible: false })),
      getTemplateForEditing: vi.fn(async () => ({ id: 'template-1', permission_schema_visible: true })),
    } as unknown as TemplateReadService,
    samlService: {
      getPublicConfig: vi.fn(async () => ({ ssoEnabled: true, ssoButtonLabel: '' })),
    } as unknown as SamlService,
    loginAuditService: {
      list: vi.fn(async () => ({ items: [], total: 0, page: 1, perPage: 20 })),
      purgeExpired: vi.fn(async () => 0),
    } as unknown as LoginAuditService,
    appSettingsService: {
      listSettings: vi.fn(async () => []),
      updateSettings: vi.fn(async () => []),
      getLoginAuditRetentionDays: vi.fn(async () => 365),
    } as unknown as AppSettingsService,
    ssoConfigService: {
      getAdminView: vi.fn(async () => ({ source: 'database', enabled: false })),
      update: vi.fn(async () => ({ source: 'database', enabled: true })),
      previewIdpMetadata: vi.fn(async () => ({ entities: [] })),
      generateSpKeyPair: vi.fn(async () => ({ source: 'database', enabled: false })),
    } as unknown as SsoConfigService,
    passwordLoginService: new PasswordLoginService(
      { email: testConfig.superadminEmail, password: testConfig.superadminPassword },
      async (email) => (email === testConfig.superadminEmail ? { id: 'root-1', status: 'active' } : null),
      sessionCookieService as unknown as SessionCookieService,
      new MemoryLoginAttemptLimiter(),
      null,
    ),
    directusTokenProvider,
    close: async () => {},
  })
}

describe('buildApp integration', () => {
  it('serves health and compatibility routes', async () => {
    const app = await createApp()

    try {
      const healthResponse = await app.inject({ method: 'GET', url: '/healthz' })
      expect(healthResponse.statusCode).toBe(200)
      expect(healthResponse.json()).toEqual({ status: 'ok' })

      const redirectResponse = await app.inject({ method: 'GET', url: '/cms' })
      expect(redirectResponse.statusCode).toBe(301)
      expect(redirectResponse.headers.location).toBe('/cms/')

      const apiMissingResponse = await app.inject({ method: 'GET', url: '/api/unknown' })
      expect(apiMissingResponse.statusCode).toBe(404)
      expect(apiMissingResponse.json()).toEqual({
        error: 'Not Found',
        message: 'The requested API route is not implemented by the helper proxy.',
      })
    } finally {
      await app.close()
    }
  })

  it('handles cors preflight', async () => {
    const app = await createApp()

    try {
      const response = await app.inject({
        method: 'OPTIONS',
        url: '/api/workflow-instances/mine',
        headers: {
          origin: 'http://localhost:5173',
        },
      })

      expect(response.statusCode).toBe(204)
      expect(response.headers['access-control-allow-origin']).toBe('http://localhost:5173')
      expect(response.headers['access-control-allow-credentials']).toBe('true')
    } finally {
      await app.close()
    }
  })

  it('returns anonymous auth state when no session cookie is present', async () => {
    const app = await createApp()

    try {
      const response = await app.inject({
        method: 'GET',
        url: '/api/auth/me',
      })

      expect(response.statusCode).toBe(200)
      expect(response.json()).toEqual({
        authenticated: false,
        userId: null,
        role: null,
        capabilities: [],
      })
    } finally {
      await app.close()
    }
  })

  it('serves directory users through the backend helper endpoint', async () => {
    const anonymousApp = await createApp()

    try {
      const anonymousResponse = await anonymousApp.inject({
        method: 'GET',
        url: '/api/directory/users',
      })

      expect(anonymousResponse.statusCode).toBe(401)
      expect(anonymousResponse.json()).toMatchObject({ error: 'AUTHENTICATION_REQUIRED' })
    } finally {
      await anonymousApp.close()
    }

    const app = await createApp({ authContextResolver: authenticatedResolver })

    try {
      const response = await app.inject({
        method: 'GET',
        url: '/api/directory/users',
      })

      expect(response.statusCode).toBe(200)
      expect(response.json()).toEqual({
        data: [
          expect.objectContaining({
            id: 'user-1',
            email: 'test@example.com',
          }),
        ],
      })
    } finally {
      await app.close()
  }
})

  it('serves directory tags through the backend helper endpoint', async () => {
    const app = await createApp({ authContextResolver: authenticatedResolver })

    try {
      const response = await app.inject({
        method: 'GET',
        url: '/api/directory/tags?type=group',
      })

      expect(response.statusCode).toBe(200)
      expect(response.json()).toEqual({
        data: [expect.objectContaining({ id: 'group-1' })],
      })

      const invalidResponse = await app.inject({
        method: 'GET',
        url: '/api/directory/tags?type=bogus',
      })

      expect(invalidResponse.statusCode).toBe(400)
      expect(invalidResponse.json()).toMatchObject({ error: 'DIRECTORY_TAG_KIND_INVALID' })
    } finally {
      await app.close()
  }
})

  describe('role matrix', () => {
    const templateRoutes = [
      { method: 'GET', url: '/api/templates/template-1/editor' },
      { method: 'POST', url: '/api/templates', payload: { templateRawSchema: {} } },
      { method: 'POST', url: '/api/templates/template-1/publish', payload: { expectedCurrentVersionId: 'v1' } },
    ] as const
    const adminRoutes = [
      { method: 'GET', url: '/api/admin/users' },
      { method: 'GET', url: '/api/admin/tag-types' },
      { method: 'GET', url: '/api/admin/tags/group' },
      { method: 'PATCH', url: '/api/admin/users/user-2/status', payload: { status: 'active' } },
      { method: 'PATCH', url: '/api/admin/users/user-2/archive' },
      { method: 'PATCH', url: '/api/admin/users/user-2/role', payload: { role: 'editor' } },
    ] as const
    const superadminRoutes = [
      { method: 'GET', url: '/api/admin/login-audit' },
      { method: 'POST', url: '/api/admin/login-audit/purge' },
      { method: 'GET', url: '/api/admin/settings' },
      { method: 'PATCH', url: '/api/admin/settings', payload: { settings: {} } },
      { method: 'GET', url: '/api/admin/sso' },
      { method: 'PATCH', url: '/api/admin/sso', payload: { enabled: true } },
      { method: 'POST', url: '/api/admin/sso/idp-preview', payload: { url: 'https://idp.example.edu/metadata' } },
      { method: 'POST', url: '/api/admin/sso/sp-keypair' },
    ] as const
    const sessionRoutes = [
      { method: 'GET', url: '/api/directory/users' },
      { method: 'GET', url: '/api/workflow-instances/mine' },
      { method: 'GET', url: '/api/templates' },
      { method: 'GET', url: '/api/templates/template-1' },
    ] as const
    type MatrixRoute = { method: 'GET' | 'POST' | 'PATCH'; url: string; payload?: object }

    const inject = (app: FastifyInstance, route: MatrixRoute) => app.inject({
      method: route.method,
      url: route.url,
      payload: route.payload,
    })

    it.each([...templateRoutes, ...adminRoutes, ...superadminRoutes, ...sessionRoutes])('anonymous: $method $url answers 401', async (route) => {
      const app = await createApp()

      try {
        const response = await inject(app, route)

        expect(response.statusCode).toBe(401)
        expect(response.json()).toMatchObject({ error: 'AUTHENTICATION_REQUIRED' })
      } finally {
        await app.close()
      }
    })

    it.each(templateRoutes)('user: $url is refused', async (route) => {
      const app = await createApp({ authContextResolver: authenticatedResolver, role: 'user' })

      try {
        const response = await inject(app, route)

        expect(response.statusCode).toBe(403)
        expect(response.json()).toMatchObject({ error: 'EDITOR_REQUIRED' })
      } finally {
        await app.close()
      }
    })

    it.each(['editor', 'admin', 'superadmin'] as const)('%s passes the template gate', async (role) => {
      const app = await createApp({ authContextResolver: authenticatedResolver, role })

      try {
        for (const route of templateRoutes) {
          const response = await inject(app, route)

          expect(response.statusCode).not.toBe(401)
          expect(response.statusCode).not.toBe(403)
        }
      } finally {
        await app.close()
      }
    })

    it.each(['user', 'editor'] as const)('%s is refused on every admin route', async (role) => {
      const app = await createApp({ authContextResolver: authenticatedResolver, role })

      try {
        for (const route of adminRoutes) {
          const response = await inject(app, route)

          expect(response.statusCode, route.url).toBe(403)
          expect(response.json()).toMatchObject({ error: 'ADMIN_REQUIRED' })
        }
      } finally {
        await app.close()
      }
    })

    it.each(['admin', 'superadmin'] as const)('%s passes the admin gate', async (role) => {
      const app = await createApp({ authContextResolver: authenticatedResolver, role })

      try {
        for (const route of adminRoutes) {
          const response = await inject(app, route)

          expect(response.statusCode, route.url).not.toBe(401)
          expect(response.statusCode, route.url).not.toBe(403)
        }
      } finally {
        await app.close()
      }
    })

    it.each(['user', 'editor', 'admin'] as const)('%s is refused on every superadmin-only route', async (role) => {
      const app = await createApp({ authContextResolver: authenticatedResolver, role })

      try {
        for (const route of superadminRoutes) {
          const response = await inject(app, route)

          expect(response.statusCode, route.url).toBe(403)
          expect(response.json()).toMatchObject({ error: 'SUPERADMIN_REQUIRED' })
        }
      } finally {
        await app.close()
      }
    })

    it('superadmin passes the SSO and login audit gates', async () => {
      const app = await createApp({ authContextResolver: authenticatedResolver, role: 'superadmin' })

      try {
        for (const route of superadminRoutes) {
          const response = await inject(app, route)

          expect(response.statusCode, route.url).toBe(200)
        }
      } finally {
        await app.close()
      }
    })

    it.each(['user', 'editor', 'admin', 'superadmin'] as const)('%s reaches every session route', async (role) => {
      const app = await createApp({ authContextResolver: authenticatedResolver, role })

      try {
        for (const route of sessionRoutes) {
          const response = await inject(app, route)

          expect(response.statusCode, route.url).toBe(200)
        }
      } finally {
        await app.close()
      }
    })

    it('a user manages only their own picture, an admin anyone\'s', async () => {
      const userApp = await createApp({ authContextResolver: authenticatedResolver, role: 'user' })
      const adminApp = await createApp({ authContextResolver: authenticatedResolver, role: 'admin' })

      try {
        const own = await userApp.inject({ method: 'DELETE', url: '/api/admin/users/user-1/avatar' })
        const foreign = await userApp.inject({ method: 'DELETE', url: '/api/admin/users/user-2/avatar' })
        const asAdmin = await adminApp.inject({ method: 'DELETE', url: '/api/admin/users/user-2/avatar' })

        expect(own.statusCode).not.toBe(403)
        expect(foreign.statusCode).toBe(403)
        expect(asAdmin.statusCode).not.toBe(403)
      } finally {
        await userApp.close()
        await adminApp.close()
      }
    })

    it.each([
      { method: 'PATCH', url: '/api/admin/users/user-1/status', payload: { status: 'suspended' } },
      { method: 'PATCH', url: '/api/admin/users/user-1/status-toggle' },
      { method: 'PATCH', url: '/api/admin/users/user-1/archive' },
      { method: 'PATCH', url: '/api/admin/users/user-1/profile', payload: { status: 'archived' } },
      { method: 'PATCH', url: '/api/admin/users/bulk/archive', payload: { userIds: ['user-2', 'user-1'] } },
      { method: 'PATCH', url: '/api/admin/users/bulk/status-toggle', payload: { userIds: ['user-1'] } },
    ] as const)('an admin cannot lock out their own account: $url', async (route) => {
      const app = await createApp({ authContextResolver: authenticatedResolver, role: 'admin' })

      try {
        const response = await inject(app, route)

        expect(response.statusCode).toBe(403)
        expect(response.json()).toMatchObject({ error: 'OWN_STATUS_LOCKED' })
      } finally {
        await app.close()
      }
    })

    it.each([
      ['user', []],
      ['editor', ['templates:edit']],
      ['admin', ['templates:edit', 'users:manage', 'settings:manage']],
    ] as const)('/api/auth/me reports the %s capabilities', async (role, capabilities) => {
      const app = await createApp({ authContextResolver: authenticatedResolver, role })

      try {
        const response = await app.inject({ method: 'GET', url: '/api/auth/me' })

        expect(response.json()).toEqual({ authenticated: true, userId: 'user-1', role, capabilities })
      } finally {
        await app.close()
      }
    })
  })

  it('has no Directus proxy under /api, not even for a signed-in admin', async () => {
    const proxyRequest = vi.fn()
    const app = await createApp({
      authContextResolver: authenticatedResolver,
      proxyService: { proxyRequest },
      role: 'admin',
    })

    try {
      for (const request of [
        { method: 'GET', url: '/api/directus/items/template?fields=user_created.email' },
        { method: 'GET', url: '/api/directus/items/instance?limit=1' },
        { method: 'GET', url: '/api/directus/users' },
        { method: 'GET', url: '/api/directus/assets/file-1' },
        { method: 'POST', url: '/api/directus/items/template' },
        { method: 'PATCH', url: '/api/directus/users/user-1' },
      ] as const) {
        const response = await app.inject({ method: request.method, url: request.url, payload: request.method === 'GET' ? undefined : {} })

        expect(response.statusCode, request.url).toBe(404)
      }

      expect(proxyRequest).not.toHaveBeenCalled()
    } finally {
      await app.close()
    }
  })

  it('passes uploaded files without saving form data', async () => {    const uploadFilesToField = vi.fn(async () => ({ files: [] }))
    const boundary = 'formworkflow-test-boundary'
    const payload = Buffer.from([
      `--${boundary}`,
      'Content-Disposition: form-data; name="formData"',
      '',
      JSON.stringify({
        title: 'Edited title',
        tags: ['one', 'two'],
        details: { note: 'Keep me' },
      }),
      `--${boundary}`,
      'Content-Disposition: form-data; name="files"; filename="document.pdf"',
      'Content-Type: application/pdf',
      '',
      'test-pdf',
      `--${boundary}--`,
      '',
    ].join('\r\n'))
    const app = await createApp({
      authContextResolver: {
        resolveFromRequest: vi.fn(async () => ({
          resolution: 'authenticated' as const,
          sessionId: 'session-1',
          session: {
            sessionId: 'session-1',
            userId: 'user-1',
            createdAt: new Date().toISOString(),
            expiresAt: new Date().toISOString(),
          },
        })),
        clearSession: vi.fn(async () => {}),
      },
      workflowFileService: {
        uploadFilesToField,
        discardStagedFile: vi.fn(),
        authorizeFileDownload: vi.fn(),
      },
    })

    try {
      const response = await app.inject({
        method: 'POST',
        url: '/api/workflow-instances/instance-1/fields/attachments/files',
        headers: {
          'content-type': `multipart/form-data; boundary=${boundary}`,
          cookie: 'formworkflow_session=session-1',
        },
        payload,
      })

      expect(response.statusCode).toBe(200)
      expect(uploadFilesToField).toHaveBeenCalledTimes(1)
      const [instanceId, userId, fieldKey, files] =
        uploadFilesToField.mock.calls[0] as unknown as Parameters<WorkflowFileService['uploadFilesToField']>
      expect({ instanceId, userId, fieldKey }).toEqual({
        instanceId: 'instance-1',
        userId: 'user-1',
        fieldKey: 'attachments',
      })
      expect(files).toHaveLength(1)
      expect(files[0]).toMatchObject({
        name: 'document.pdf',
        type: 'application/pdf',
        size: 8,
      })
    } finally {
      await app.close()
    }
  })

  it('hands the version the client worked from to the workflow service', async () => {
    const saveDraft = vi.fn(async () => ({}))
    const transitionInstance = vi.fn(async () => ({}))
    const app = await createApp({
      authContextResolver: authenticatedResolver,
      workflowInstanceService: { saveDraft, transitionInstance } as never,
    })
    const draft = (payload: object) => app.inject({ method: 'PATCH', url: '/api/workflow-instances/instance-1/draft', payload })
    const approve = (payload: object) => app.inject({ method: 'POST', url: '/api/workflow-instances/instance-1/transitions/approve', payload })

    try {
      await draft({ formData: { a: '1' }, expectedDateUpdated: 'v1' })
      expect(saveDraft).toHaveBeenLastCalledWith('instance-1', 'user-1', { a: '1' }, 'v1')
      await draft({ formData: { a: '1' }, expectedDateUpdated: null })
      expect(saveDraft).toHaveBeenLastCalledWith('instance-1', 'user-1', { a: '1' }, null)
      // The body itself is the form here, so nothing in it is a version.
      await draft({ a: '1' })
      expect(saveDraft).toHaveBeenLastCalledWith('instance-1', 'user-1', { a: '1' }, undefined)

      await approve({ expectedDateUpdated: 'v1' })
      expect(transitionInstance).toHaveBeenLastCalledWith('instance-1', 'user-1', 'approve', expect.objectContaining({ expectedDateUpdated: 'v1' }))
      await approve({})
      expect(transitionInstance).toHaveBeenLastCalledWith('instance-1', 'user-1', 'approve', expect.objectContaining({ expectedDateUpdated: undefined }))
    } finally {
      await app.close()
    }
  })

  it('redirects browser workflow file downloads to the frontend access denied page', async () => {
    const app = await createApp({
      authContextResolver: {
        resolveFromRequest: vi.fn(async () => ({
          resolution: 'authenticated' as const,
          sessionId: 'session-1',
          session: {
            sessionId: 'session-1',
            userId: 'user-2',
            createdAt: new Date().toISOString(),
            expiresAt: new Date().toISOString(),
          },
        })),
        clearSession: vi.fn(async () => {}),
      },
      workflowFileService: {
        uploadFilesToField: vi.fn(),
        authorizeFileDownload: vi.fn(async () => {
          throw new AppError(403, 'WORKFLOW_ACCESS_DENIED', 'You do not have access to this form.', {
            noAccessReason: 'not_assigned',
          })
        }),
      },
    })

    try {
      const response = await app.inject({
        method: 'GET',
        url: '/api/workflow-instances/instance-1/fields/diak-lista.0.diak-cv/files/file-1/example.jpg',
        headers: {
          accept: 'text/html',
          'sec-fetch-mode': 'navigate',
          cookie: 'formworkflow_session=session-1',
        },
      })

      expect(response.statusCode).toBe(302)
      expect(response.headers.location).toBe('/workflow-file-access-denied')
      expect(response.headers['cache-control']).toContain('no-store')
    } finally {
      await app.close()
    }
  })

  it('disables caching for successful protected workflow file downloads', async () => {
    const app = await createApp({
      authContextResolver: {
        resolveFromRequest: vi.fn(async () => ({
          resolution: 'authenticated' as const,
          sessionId: 'session-1',
          session: {
            sessionId: 'session-1',
            userId: 'user-1',
            createdAt: new Date().toISOString(),
            expiresAt: new Date().toISOString(),
          },
        })),
        clearSession: vi.fn(async () => {}),
      },
      workflowFileService: {
        uploadFilesToField: vi.fn(),
        authorizeFileDownload: vi.fn(async () => ({
          upstreamPath: '/assets/file-1/example.jpg?download',
        })),
      },
    })

    try {
      const response = await app.inject({
        method: 'GET',
        url: '/api/workflow-instances/instance-1/fields/diak-lista.0.diak-cv/files/file-1/example.jpg',
        headers: {
          cookie: 'formworkflow_session=session-1',
        },
      })

      expect(response.statusCode).toBe(200)
      expect(response.headers['cache-control']).toContain('no-store')
      expect(response.headers.pragma).toBe('no-cache')
      expect(response.headers.expires).toBe('0')
    } finally {
      await app.close()
    }
  })

  describe('user avatars', () => {
    it('requires a session', async () => {
      const getUserAvatarFileId = vi.fn(async () => 'avatar-file-1')
      const app = await createApp({ getUserAvatarFileId })

      try {
        const response = await app.inject({ method: 'GET', url: '/api/users/user-2/avatar' })

        expect(response.statusCode).toBe(401)
        expect(response.json().error).toBe('AUTHENTICATION_REQUIRED')
        expect(getUserAvatarFileId).not.toHaveBeenCalled()
      } finally {
        await app.close()
      }
    })

    it('serves the file stored on the user, ignoring client-supplied values', async () => {
      const app = await createApp({ authContextResolver: authenticatedResolver })

      try {
        const response = await app.inject({
          method: 'GET',
          url: '/api/users/user-2/avatar?v=attacker-file&download=true',
        })

        expect(response.statusCode).toBe(200)
        expect(response.json()).toEqual({
          proxied: true,
          label: 'user-avatar',
          path: '/assets/avatar-file-1',
        })
        expect(response.headers['cache-control']).toBe('private, max-age=86400')
        expect(response.headers['x-content-type-options']).toBe('nosniff')
      } finally {
        await app.close()
      }
    })

    it('answers 404 for a user without a picture', async () => {
      const app = await createApp({
        authContextResolver: authenticatedResolver,
        getUserAvatarFileId: vi.fn(async () => ''),
      })

      try {
        const response = await app.inject({ method: 'GET', url: '/api/users/user-2/avatar' })

        expect(response.statusCode).toBe(404)
        expect(response.json().error).toBe('AVATAR_NOT_FOUND')
      } finally {
        await app.close()
      }
    })

    it('answers the same 404 for an unknown user', async () => {
      const app = await createApp({
        authContextResolver: authenticatedResolver,
        getUserAvatarFileId: vi.fn(async () => {
          throw new AppError(403, 'DIRECTUS_REQUEST_FAILED', 'Forbidden')
        }),
      })

      try {
        const response = await app.inject({ method: 'GET', url: '/api/users/unknown/avatar' })

        expect(response.statusCode).toBe(404)
        expect(response.json().error).toBe('AVATAR_NOT_FOUND')
      } finally {
        await app.close()
      }
    })

    it('does not hide a Directus outage as a missing picture', async () => {
      const app = await createApp({
        authContextResolver: authenticatedResolver,
        getUserAvatarFileId: vi.fn(async () => {
          throw new AppError(502, 'DIRECTUS_REQUEST_FAILED', 'Upstream failed')
        }),
      })

      try {
        const response = await app.inject({ method: 'GET', url: '/api/users/user-2/avatar' })

        expect(response.statusCode).toBe(502)
      } finally {
        await app.close()
      }
    })
  })

  it('keeps roles and the account status out of the shared directory', async () => {
    const app = await createApp({ authContextResolver: authenticatedResolver })

    try {
      const response = await app.inject({ method: 'GET', url: '/api/directory/users' })
      const [user] = response.json().data as Array<Record<string, unknown>>

      expect(response.statusCode).toBe(200)
      expect(user).toHaveProperty('name')
      expect(user).toHaveProperty('isActive')
      for (const field of ['isAdmin', 'isRoleLocked', 'appRole', 'status', 'avatarFileId', 'legacyDepartment']) {
        expect(user).not.toHaveProperty(field)
      }
    } finally {
      await app.close()
    }
  })

  it('creates sessions only through SSO or the superadmin password', async () => {
    const app = await createApp()

    try {
      const response = await app.inject({
        method: 'POST',
        url: '/api/auth/session',
        headers: { 'content-type': 'application/json' },
        payload: JSON.stringify({ userId: 'user-1' }),
      })

      expect(response.statusCode).toBe(404)
      expect(response.headers['set-cookie']).toBeUndefined()

      const config = await app.inject({ method: 'GET', url: '/api/auth/config' })
      expect(config.json()).toEqual({ ssoEnabled: true, ssoButtonLabel: '', passwordLoginEnabled: true })
    } finally {
      await app.close()
    }
  })

  describe('superadmin password login', () => {
    const login = (app: FastifyInstance, email: string, password: string) => app.inject({
      method: 'POST',
      url: '/api/auth/login',
      headers: { 'content-type': 'application/json', 'x-forwarded-for': '203.0.113.7' },
      payload: JSON.stringify({ email, password, remember: true }),
    })

    it('signs in the superadmin, case-insensitive on the e-mail address', async () => {
      const app = await createApp()

      try {
        const response = await login(app, 'Root@Example.com', 'correct horse battery staple')

        expect(response.statusCode).toBe(200)
        expect(response.json()).toEqual({ authenticated: true, userId: 'root-1' })
        expect(response.headers['set-cookie']).toContain('formworkflow_session=session-1')
      } finally {
        await app.close()
      }
    })

    it('refuses a wrong password or another account with the same answer', async () => {
      const app = await createApp()

      try {
        for (const [email, password] of [
          ['root@example.com', 'wrong'],
          ['test@example.com', 'correct horse battery staple'],
        ] as const) {
          const response = await login(app, email, password)

          expect(response.statusCode).toBe(401)
          expect(response.json()).toMatchObject({ error: 'INVALID_CREDENTIALS' })
          expect(response.headers['set-cookie']).toBeUndefined()
        }
      } finally {
        await app.close()
      }
    })

    it('blocks the address after five failures, even with the right password', async () => {
      const app = await createApp()

      try {
        for (let attempt = 0; attempt < 5; attempt += 1) {
          expect((await login(app, 'root@example.com', 'wrong')).statusCode).toBe(401)
        }

        const blocked = await login(app, 'root@example.com', 'correct horse battery staple')
        expect(blocked.statusCode).toBe(429)
        expect(blocked.json()).toMatchObject({ error: 'LOGIN_RATE_LIMITED' })
      } finally {
        await app.close()
      }
    })
  })

  it('no longer proxies any /files path', async () => {
    const proxyRequest = vi.fn()
    const app = await createApp({
      authContextResolver: authenticatedResolver,
      proxyService: { proxyRequest },
    })

    try {
      for (const url of ['/files/assets/secret-file', '/files/profilepictures/secret-file/x.pdf']) {
        const response = await app.inject({ method: 'GET', url })
        expect(response.statusCode).toBe(404)
      }

      expect(proxyRequest).not.toHaveBeenCalled()
    } finally {
      await app.close()
    }
  })
})
