import http from 'node:http'
import Fastify from 'fastify'
import { afterEach, describe, expect, it } from 'vitest'
import { buildApp } from '../app/buildApp.js'
import type { AvatarService } from '../modules/admin-users/avatarService.js'
import type { AdminAuditService } from '../modules/admin-users/adminAuditService.js'
import type { AdminUsersService } from '../modules/admin-users/adminUsersService.js'
import { SessionCookieService } from '../modules/auth-core/sessionCookieService.js'
import type { AuthContextResolver } from '../modules/auth-core/types.js'
import type { DirectusTokenProvider } from '../modules/directus/directusTokenProvider.js'
import { DirectusUsersClient } from '../modules/directus/directusUsersClient.js'
import { DeclarativeRoutePolicyResolver } from '../modules/proxy/routePolicy.js'
import { ProxyService } from '../modules/proxy/proxyService.js'
import type { TemplateReadService } from '../modules/workflow/templateReadService.js'
import { WorkflowInstanceService } from '../modules/workflow/workflowInstanceService.js'
import type { AppConfig } from '../shared/config.js'
import type { DirectoryService } from '../modules/directory/directoryService.js'
import type { WorkflowFileService } from '../modules/workflow/workflowFileService.js'

const upstreamServers: http.Server[] = []

const startUpstream = async (
  listener: (request: http.IncomingMessage, response: http.ServerResponse) => void,
): Promise<{ server: http.Server; baseUrl: string }> => {
  const server = http.createServer(listener)
  upstreamServers.push(server)

  await new Promise<void>((resolve) => {
    server.listen(0, '127.0.0.1', () => resolve())
  })

  const address = server.address()
  if (!address || typeof address === 'string') {
    throw new Error('Failed to determine upstream server address.')
  }

  return {
    server,
    baseUrl: `http://127.0.0.1:${address.port}`,
  }
}

afterEach(async () => {
  await Promise.all(
    upstreamServers.splice(0).map(
      (server) =>
        new Promise<void>((resolve, reject) => {
          server.close((error) => {
            if (error) {
              reject(error)
              return
            }

            resolve()
          })
        }),
    ),
  )
})

describe('ProxyService', () => {
  it('sends the length of the JSON body it writes, not the length it received', async () => {
    const upstream = await startUpstream((request, response) => {
      const chunks: Buffer[] = []
      request.on('data', (chunk: Buffer) => chunks.push(chunk))
      request.on('end', () => response.end(Buffer.concat(chunks)))
    })
    const proxyService = new ProxyService({ getAdminAuthorizationHeader: async () => '', invalidate: () => {} }, 'session')
    const app = Fastify()
    app.post('/echo', (request, reply) => proxyService.proxyRequest(request, reply, {
      targetBaseUrl: upstream.baseUrl, upstreamPath: '/echo', authMode: 'none', label: 'test',
    }))

    try {
      const baseUrl = await app.listen({ port: 0, host: '127.0.0.1' })
      const response = await fetch(`${baseUrl}/echo`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: '{ "name": "\\u00c1gnes",  "ok": true }',
        signal: AbortSignal.timeout(3000),
      })
      expect(await response.json()).toEqual({ name: 'Ágnes', ok: true })
    } finally {
      await app.close()
    }
  })

  it('streams requests upstream and adds the admin token only in admin mode', async () => {
    const upstream = await startUpstream((request, response) => {
      const chunks: Buffer[] = []
      request.on('data', (chunk) => {
        chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk))
      })

      request.on('end', () => {
        response.setHeader('Content-Type', 'application/json')
        response.end(
          JSON.stringify({
            method: request.method,
            url: request.url,
            authorization: request.headers.authorization,
            body: Buffer.concat(chunks).toString('utf8'),
          }),
        )
      })
    })

    const config: AppConfig = {
      port: 8080,
      directusUrl: upstream.baseUrl,
      filesUpstream: upstream.baseUrl,
      directusToken: 'static-admin-token',
      directusAdminEmail: '',
      directusAdminPassword: '',
      superadminEmail: '',
      superadminPassword: '',
      corsOrigins: ['*'],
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

    const directusTokenProvider: DirectusTokenProvider = {
      getAdminAuthorizationHeader: async () => 'Bearer static-admin-token',
      invalidate: () => {},
    }

    const authContextResolver: AuthContextResolver = {
      resolveFromRequest: async (cookieHeader) => (cookieHeader
        ? {
          resolution: 'authenticated',
          sessionId: 'session-1',
          session: {
            sessionId: 'session-1',
            userId: 'user-1',
            createdAt: new Date().toISOString(),
            expiresAt: new Date().toISOString(),
          },
        }
        : {
          resolution: 'anonymous',
          sessionId: null,
          session: null,
        }),
      clearSession: async () => {},
    }

    const avatarService: Pick<AvatarService, 'uploadUserAvatar'> = {
      uploadUserAvatar: async () => ({
        fileId: 'file-1',
        filenameDownload: 'avatar.png',
        assetUrl: '/api/users/user-1/avatar?v=file-1',
      }),
    }

    const sessionCookieService = {
      issueUserSession: async () => ({
        session: {
          sessionId: 'session-1',
          userId: 'user-1',
          createdAt: new Date().toISOString(),
          expiresAt: new Date().toISOString(),
        },
        setCookieHeader: 'formworkflow_session=session-1; Path=/; HttpOnly',
      }),
      clearSession: async () => 'formworkflow_session=; Path=/; Max-Age=0',
      buildClearCookie: () => 'formworkflow_session=; Path=/; Max-Age=0',
    } satisfies Pick<SessionCookieService, 'issueUserSession' | 'clearSession' | 'buildClearCookie'>

    const directusUsersClient = {
      getUserAvatarFileId: async () => '',
    } satisfies Pick<DirectusUsersClient, 'getUserAvatarFileId'>

    const directoryService = {
      listUsers: async () => [],
    } satisfies Pick<DirectoryService, 'listUsers'>

    const workflowInstanceService = {
      listAccessibleInstancesForUser: async () => ({ data: [], total: 0, limit: 50, offset: 0 }),
      createInstance: async () => ({ id: 'instance-1' }),
      getAccessibleInstanceView: async () => ({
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
      }),
      saveDraft: async () => ({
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
      }),
      transitionInstance: async () => ({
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
      }),
    } satisfies Pick<
      WorkflowInstanceService,
      'listAccessibleInstancesForUser' | 'createInstance' | 'getAccessibleInstanceView' | 'saveDraft' | 'transitionInstance'
    >

    const workflowFileService = {
      uploadFilesToField: async () => ({ files: [] }),
      discardStagedFile: async () => {},
      authorizeFileDownload: async () => ({
        upstreamPath: '/assets/file-1/example.pdf?download',
      }),
    } satisfies Pick<WorkflowFileService, 'uploadFilesToField' | 'discardStagedFile' | 'authorizeFileDownload'>

    const adminUsersService = {
      listTagTypes: () => [],
      listUsers: async () => ({
        items: [],
        total: 0,
        page: 1,
        perPage: 20,
      }),
      getUserById: async () => {
        throw new Error('Not implemented in proxy integration test')
      },
      updateUserProfile: async () => {},
      updateUserStatus: async () => {},
      toggleUserStatus: async () => {},
      archiveUser: async () => {},
      archiveUsers: async () => {},
      toggleUsersStatus: async () => {},
      deleteUserAvatar: async () => {},
      listTagEntities: async () => [],
      createTagEntity: async () => ({
        id: 'tag-1',
        tagTypeKey: 'group',
        name: 'Tag',
        slug: 'tag',
        description: '',
        isActive: true,
        memberCount: 0,
      }),
      updateTagEntity: async () => ({
        id: 'tag-1',
        tagTypeKey: 'group',
        name: 'Tag',
        slug: 'tag',
        description: '',
        isActive: true,
        memberCount: 0,
      }),
      archiveTagEntity: async () => {},
      setUserTagAssignments: async () => {},
      assignTagsToUsers: async () => {},
      updateTagsForUsers: async () => {},
    } as unknown as AdminUsersService

    const adminAuditService = {
      listRowsForUser: async () => ({
        items: [],
        total: 0,
        page: 1,
        perPage: 10,
      }),
    } as unknown as AdminAuditService

    const app = await buildApp({
      config,
      authContextResolver,
      routePolicyResolver: new DeclarativeRoutePolicyResolver([
        {
          prefix: '/cms',
          label: 'cms',
          targetBaseUrl: config.directusUrl,
          authMode: 'none',
          stripPrefixValue: '/cms',
        },
      ]),
      proxyService: new ProxyService(directusTokenProvider, config.sessionCookieName),
      avatarService: avatarService as AvatarService,
      adminUsersService,
      adminAuditService,
      directoryService: directoryService as unknown as DirectoryService,
      sessionCookieService: sessionCookieService as unknown as SessionCookieService,
      directusUsersClient: directusUsersClient as unknown as DirectusUsersClient,
      workflowInstanceService: workflowInstanceService as unknown as WorkflowInstanceService,
      workflowFileService: workflowFileService as unknown as WorkflowFileService,
      templateReadService: {} as unknown as TemplateReadService,
      directusTokenProvider,
      close: async () => {},
    })

    try {
      const passthrough = await app.inject({
        method: 'POST',
        url: '/cms/items/test?draft=true',
        payload: JSON.stringify({ hello: 'world' }),
        headers: {
          'content-type': 'application/json',
          authorization: 'Bearer studio-token',
        },
      })

      expect(passthrough.statusCode).toBe(200)
      expect(passthrough.json()).toEqual({
        method: 'POST',
        url: '/items/test?draft=true',
        authorization: 'Bearer studio-token',
        body: JSON.stringify({ hello: 'world' }),
      })

      const anonymousStudio = await app.inject({ method: 'GET', url: '/cms/users' })

      expect(anonymousStudio.json().authorization).toBeUndefined()

      const adminMode = await app.inject({
        method: 'GET',
        url: '/api/workflow-instances/instance-1/fields/attachments/files/file-1',
        headers: {
          cookie: 'formworkflow_session=session-1',
          authorization: 'Bearer client-token',
        },
      })

      expect(adminMode.statusCode).toBe(200)
      expect(adminMode.json()).toEqual({
        method: 'GET',
        url: '/assets/file-1/example.pdf?download',
        authorization: 'Bearer static-admin-token',
        body: '',
      })
    } finally {
      await app.close()
    }
  })
})
