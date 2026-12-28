import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify'
import type { AppConfig } from '../../shared/config.js'
import { AppError, isAppError } from '../../shared/errors.js'
import { parseLimitOffset, toPagination } from '../../shared/pagination.js'
import { readHeaderValue } from '../../shared/headers.js'
import type { AvatarService } from '../admin-users/avatarService.js'
import type { AdminAuditService } from '../admin-users/adminAuditService.js'
import type { AdminUsersService } from '../admin-users/adminUsersService.js'
import { capabilitiesForRole, roleHasCapability, type Capability } from '../auth-core/authorization.js'
import type { AuthContextResolver } from '../auth-core/types.js'
import { toPublicDirectoryUser, type DirectoryService } from '../directory/directoryService.js'
import type { SessionCookieService } from '../auth-core/sessionCookieService.js'
import { isDirectusNotFound } from '../directus/directusApiClient.js'
import type { DirectusUsersClient } from '../directus/directusUsersClient.js'
import type { ProxyService } from '../proxy/proxyService.js'
import type { RouteMatch, RoutePolicyResolver } from '../proxy/routePolicy.js'
import { ROUTE_ACCESS } from './routeAccess.js'
import type { SamlService, SamlLoginErrorCode } from '../saml/samlService.js'
import type { SsoConfigService } from '../saml/ssoConfigService.js'
import type { LoginAuditService } from '../saml/loginAuditService.js'
import type { PasswordLoginService } from '../auth-core/passwordLoginService.js'
import type { AssignmentPresetService } from '../assignments/assignmentPresetService.js'
import type { CommentService } from '../comments/commentService.js'
import type { UserProfileService } from '../profile/userProfileService.js'
import type { AppSettingsService } from '../settings/appSettingsService.js'
import type { TemplateReadService } from '../workflow/templateReadService.js'
import type { WorkflowFileService } from '../workflow/workflowFileService.js'
import type { WorkflowInstanceService } from '../workflow/workflowInstanceService.js'

export interface HttpModuleDependencies {
  config: AppConfig
  authContextResolver: AuthContextResolver
  routePolicyResolver: RoutePolicyResolver
  proxyService: ProxyService
  avatarService: AvatarService
  adminUsersService: AdminUsersService
  adminAuditService: AdminAuditService
  directoryService: DirectoryService
  sessionCookieService: SessionCookieService
  directusUsersClient: DirectusUsersClient
  workflowInstanceService: WorkflowInstanceService
  workflowFileService: WorkflowFileService
  templateReadService: TemplateReadService
  loginAuditService: LoginAuditService
  appSettingsService: AppSettingsService
  assignmentPresetService: AssignmentPresetService
  commentService: CommentService
  userProfileService: UserProfileService
  samlService: SamlService
  ssoConfigService: SsoConfigService
  passwordLoginService: PasswordLoginService
}

const withJsonError = async (reply: FastifyReply, operation: () => Promise<void>): Promise<void> => {
  try {
    await operation()
  } catch (error) {
    if (reply.sent) {
      throw error
    }

    if (isAppError(error)) {
      await reply.code(error.statusCode).send({
        error: error.code,
        message: error.message,
        details: error.details,
      })
      return
    }

    throw error
  }
}

const parseRequestJsonBody = (value: unknown): Record<string, unknown> => {
  if (!value) {
    return {}
  }

  if (typeof value === 'object' && value !== null && !Array.isArray(value)) {
    return value as Record<string, unknown>
  }

  if (typeof value === 'string') {
    try {
      const parsed = JSON.parse(value) as unknown
      if (typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed)) {
        return parsed as Record<string, unknown>
      }
    } catch {
      throw new AppError(400, 'BAD_JSON', 'Request body must be valid JSON.')
    }
  }

  throw new AppError(400, 'BAD_REQUEST', 'Request body must be a JSON object.')
}

/**
 * The `date_updated` of the instance the client worked from; null when it was
 * never modified. Undefined (not sent) leaves the version unchecked.
 */
const readExpectedDateUpdated = (body: Record<string, unknown>): string | null | undefined => {
  if (body.expectedDateUpdated === undefined) return undefined
  return typeof body.expectedDateUpdated === 'string' ? body.expectedDateUpdated : null
}

const readRequestFormBody = async(value: unknown): Promise<URLSearchParams> => {
  if (typeof value === 'string') {
    return new URLSearchParams(value)
  }

  if (value && typeof (value as AsyncIterable<unknown>)[Symbol.asyncIterator] === 'function') {
    let text = ''
    for await (const chunk of value as AsyncIterable<Buffer | string>) {
      text += chunk.toString()
    }

    return new URLSearchParams(text)
  }

  return new URLSearchParams()
}

const samlErrorCodeFor = (error: unknown): SamlLoginErrorCode => {
  if (error instanceof AppError) {
    switch (error.code) {
      case 'SAML_DISABLED':
        return 'saml_disabled'
      case 'SAML_IDENTITY_MISSING':
        return 'saml_missing_identity'
      case 'SAML_USER_UNKNOWN':
      case 'SAML_USER_CONFLICT':
      case 'SAML_USER_INACTIVE':
        return 'saml_user_denied'
      case 'SAML_RELAY_EXPIRED':
        return 'saml_expired'
      case 'SAML_USER_RESOLUTION_FAILED':
        return 'saml_upstream_error'
      default:
        return 'saml_invalid_response'
    }
  }

  return 'saml_upstream_error'
}

const parseUrlSearchParams = (requestUrl: string): URLSearchParams =>
  new URL(requestUrl, 'http://internal.local').searchParams

const readSearchParam = (searchParams: URLSearchParams, key: string): string =>
  searchParams.get(key)?.trim() ?? ''

const readClientIpAddress = (request: FastifyRequest): string => {
  const forwarded = readHeaderValue(request.headers['x-forwarded-for']).split(',')[0]?.trim() ?? ''
  const candidate = forwarded || request.ip || ''
  return candidate.slice(0, 64)
}

const readUserAgent = (request: FastifyRequest): string =>
  readHeaderValue(request.headers['user-agent']).slice(0, 512)

const retentionCutoffIso = (retentionDays: number): string =>
  new Date(Date.now() - retentionDays * 24 * 60 * 60 * 1000).toISOString()

const readSearchParamList = (searchParams: URLSearchParams, key: string): string[] => {
  const directValues = searchParams.getAll(key).map((item) => item.trim()).filter(Boolean)
  if (directValues.length > 0) {
    return directValues
  }

  const csvValue = searchParams.get(key)?.trim() ?? ''
  if (!csvValue) {
    return []
  }

  return csvValue.split(',').map((item) => item.trim()).filter(Boolean)
}

const requireAuthenticatedUserId = (reply: FastifyReply): string => {
  const authContext = reply.request.authContext

  if (authContext.resolution === 'unavailable') {
    throw new AppError(503, 'SESSION_UNAVAILABLE', 'The current session could not be validated.')
  }

  const userId = authContext.session?.userId?.trim() ?? ''
  if (!userId) {
    throw new AppError(401, 'AUTHENTICATION_REQUIRED', 'An authenticated session is required.')
  }

  return userId
}

const requireCapability = async (
  reply: FastifyReply,
  directoryService: DirectoryService,
  capability: Capability,
): Promise<void> => {
  const role = await directoryService.getUserRole(requireAuthenticatedUserId(reply))
  if (roleHasCapability(role, capability)) {
    return
  }

  switch (capability) {
    case 'templates:edit':
      throw new AppError(403, 'EDITOR_REQUIRED', 'This operation requires template editor privileges.')
    case 'sso:manage':
    case 'login-audit:manage':
      throw new AppError(403, 'SUPERADMIN_REQUIRED', 'This operation requires superadmin privileges.')
    default:
      throw new AppError(403, 'ADMIN_REQUIRED', 'This operation requires administrator privileges.')
  }
}

// An administrator locking out their own account could leave nobody to undo it.
const assertNotOwnAccount = (reply: FastifyReply, userIds: string[]): void => {
  if (userIds.includes(requireAuthenticatedUserId(reply))) {
    throw new AppError(403, 'OWN_STATUS_LOCKED', 'You cannot change the status of your own account.')
  }
}

const assertRouteAccess = async (
  route: RouteMatch,
  reply: FastifyReply,
  directoryService: DirectoryService,
): Promise<void> => {
  const access = ROUTE_ACCESS[route.type]

  switch (access) {
    case 'public':
    case 'session-in-handler':
      return
    case 'session':
      requireAuthenticatedUserId(reply)
      return
    case 'own-or-users-manage': {
      const userId = requireAuthenticatedUserId(reply)
      const isOwnRecord = 'userId' in route && route.userId === userId
      if (!isOwnRecord) {
        await requireCapability(reply, directoryService, 'users:manage')
      }
      return
    }
    default:
      await requireCapability(reply, directoryService, access)
  }
}

// An unknown user gets the same 404 as a user without a picture, so ids
// cannot be probed through this route.
const readUserAvatarFileId = async (
  directusUsersClient: DirectusUsersClient,
  userId: string,
): Promise<string> => {
  try {
    return await directusUsersClient.getUserAvatarFileId(userId)
  } catch (error) {
    if (isDirectusNotFound(error)) {
      return ''
    }

    throw error
  }
}

const isWorkflowFileBrowserNavigation = (request: FastifyRequest): boolean => {
  const secFetchMode = readHeaderValue(request.headers['sec-fetch-mode'])
  const secFetchDest = readHeaderValue(request.headers['sec-fetch-dest'])
  const accept = readHeaderValue(request.headers.accept).toLowerCase()

  return secFetchMode === 'navigate'
    || secFetchDest === 'document'
    || accept.includes('text/html')
}

export const registerHttpRoutes = async (
  fastify: FastifyInstance,
  dependencies: HttpModuleDependencies,
): Promise<void> => {
  fastify.addHook('onRequest', async (request) => {
    request.authContext = await dependencies.authContextResolver.resolveFromRequest(request.headers.cookie)
  })

  fastify.options('*', async (_, reply) => {
    await reply.code(204).send()
  })

  fastify.route({
    method: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD'],
    url: '/*',
    handler: async (request, reply) => {
      const route = dependencies.routePolicyResolver.resolve(request.url, request.method)

      let authorized = false
      await withJsonError(reply, async () => {
        await assertRouteAccess(route, reply, dependencies.directoryService)
        authorized = true
      })
      if (!authorized) {
        return
      }

      if (route.type === 'health') {
        await reply.code(200).send({ status: 'ok' })
        return
      }

      if (route.type === 'redirect') {
        await reply.redirect(route.location, 301)
        return
      }

      if (route.type === 'api-not-found') {
        await reply.code(404).send({
          error: 'Not Found',
          message: 'The requested API route is not implemented by the helper proxy.',
        })
        return
      }

      if (route.type === 'not-found') {
        await reply.code(404).send({ error: 'Not Found' })
        return
      }

      if (route.type === 'auth-me') {
        const sessionUserId = request.authContext.session?.userId?.trim() ?? ''
        const authenticated = request.authContext.resolution === 'authenticated' && Boolean(sessionUserId)
        const role = authenticated ? await dependencies.directoryService.getUserRole(sessionUserId) : null
        await reply.code(200).send({
          authenticated,
          userId: sessionUserId || null,
          role,
          capabilities: role ? capabilitiesForRole(role) : [],
        })
        return
      }

      if (route.type === 'auth-config') {
        await withJsonError(reply, async () => {
          const sso = await dependencies.samlService.getPublicConfig()
          await reply.code(200).send({
            ssoEnabled: sso.ssoEnabled,
            ssoButtonLabel: sso.ssoButtonLabel,
            passwordLoginEnabled: dependencies.passwordLoginService.isEnabled,
          })
        })
        return
      }

      if (route.type === 'auth-password-login') {
        await withJsonError(reply, async () => {
          const body = parseRequestJsonBody(request.body)
          const result = await dependencies.passwordLoginService.login(
            { email: body.email, password: body.password, remember: body.remember },
            { ipAddress: readClientIpAddress(request), userAgent: readUserAgent(request) },
          )
          reply.header('Set-Cookie', result.setCookieHeader)
          await reply.code(200).send({ authenticated: true, userId: result.userId })
        })
        return
      }

      if (route.type === 'auth-session') {
        await withJsonError(reply, async () => {
          const clearCookieHeader = await dependencies.sessionCookieService.clearSession(request.authContext.sessionId)
          reply.header('Set-Cookie', clearCookieHeader)
          await reply.code(200).send({ authenticated: false, userId: null })
        })
        return
      }

      if (route.type === 'auth-logout') {
        await withJsonError(reply, async () => {
          const clearCookieHeader = await dependencies.sessionCookieService.clearSession(request.authContext.sessionId)
          reply.header('Set-Cookie', clearCookieHeader)
          await reply.code(200).send({ authenticated: false, userId: null })
        })
        return
      }

      if (route.type === 'saml-metadata') {
        await withJsonError(reply, async () => {
          const metadata = await dependencies.samlService.getMetadataXml()
          reply.header('Content-Type', 'application/xml')
          await reply.code(200).send(metadata)
        })
        return
      }

      if (route.type === 'saml-login') {
        try {
          const params = parseUrlSearchParams(request.url)
          const returnPath = readSearchParam(params, 'return')
          const rememberParam = readSearchParam(params, 'remember').toLowerCase()
          const forceParam = readSearchParam(params, 'force').toLowerCase()
          const loginUrl = await dependencies.samlService.buildLoginUrl(returnPath || null, {
            // Absent flag preserves the historical default (persistent session).
            remember: rememberParam === '' ? true : rememberParam === '1' || rememberParam === 'true',
            forceAuthn: forceParam === '1' || forceParam === 'true',
          })
          await reply.redirect(loginUrl)
        } catch (error) {
          await reply.redirect(await dependencies.samlService.buildErrorRedirect(samlErrorCodeFor(error)))
        }
        return
      }

      if (route.type === 'saml-acs') {
        try {
          const form = await readRequestFormBody(request.body)
          const result = await dependencies.samlService.consumeLoginResponse(
            form.get('SAMLResponse') ?? '',
            form.get('RelayState'),
            {
              ipAddress: readClientIpAddress(request),
              userAgent: readUserAgent(request),
            },
          )
          reply.header('Set-Cookie', result.setCookieHeader)
          await reply.redirect(await dependencies.samlService.buildPostLoginUrl(result))
        } catch (error) {
          await reply.redirect(await dependencies.samlService.buildErrorRedirect(samlErrorCodeFor(error)))
        }
        return
      }

      if (route.type === 'directory-users') {
        await withJsonError(reply, async () => {
          const users = await dependencies.directoryService.listUsers()
          await reply.code(200).send({ data: users.map(toPublicDirectoryUser) })
        })
        return
      }

      if (route.type === 'directory-tags') {
        await withJsonError(reply, async () => {
          const tagType = readSearchParam(parseUrlSearchParams(request.url), 'type')
          if (tagType !== 'group' && tagType !== 'department' && tagType !== 'project') {
            throw new AppError(400, 'DIRECTORY_TAG_KIND_INVALID', 'Query param "type" must be group, department or project.')
          }
          const tags = await dependencies.directoryService.listTags(tagType)
          await reply.code(200).send({ data: tags })
        })
        return
      }

      if (route.type === 'admin-tag-types') {
        await withJsonError(reply, async () => {
          await reply.code(200).send({ data: dependencies.adminUsersService.listTagTypes() })
        })
        return
      }

      if (route.type === 'admin-users-list') {
        await withJsonError(reply, async () => {
          const searchParams = parseUrlSearchParams(request.url)
          const { page, perPage } = toPagination(
            readSearchParam(searchParams, 'page'),
            readSearchParam(searchParams, 'perPage'),
            20,
            200,
          )
          const usersPage = await dependencies.adminUsersService.listUsers({
            search: readSearchParam(searchParams, 'search'),
            status: readSearchParam(searchParams, 'status'),
            departmentIds: readSearchParamList(searchParams, 'department'),
            projectIds: readSearchParamList(searchParams, 'project'),
            page,
            perPage,
            sortBy: readSearchParam(searchParams, 'sortBy'),
            sortDir: readSearchParam(searchParams, 'sortDir'),
          })

          await reply.code(200).send({ data: usersPage })
        })
        return
      }

      if (route.type === 'admin-user-view') {
        await withJsonError(reply, async () => {
          const user = await dependencies.adminUsersService.getUserById(route.userId)
          await reply.code(200).send({ data: user })
        })
        return
      }

      if (route.type === 'admin-user-activity') {
        await withJsonError(reply, async () => {
          const searchParams = parseUrlSearchParams(request.url)
          const { page, perPage } = toPagination(
            readSearchParam(searchParams, 'page'),
            readSearchParam(searchParams, 'perPage'),
            10,
            100,
          )
          const pageResult = await dependencies.adminAuditService.listRowsForUser(route.userId, {
            includeRelatedInstances: readSearchParam(searchParams, 'includeRelated') === '1',
            page,
            perPage,
          })
          await reply.code(200).send({ data: pageResult })
        })
        return
      }

      if (route.type === 'admin-tag-entities') {
        await withJsonError(reply, async () => {
          const entities = await dependencies.adminUsersService.listTagEntities(route.tagTypeKey)
          await reply.code(200).send({ data: entities })
        })
        return
      }

      if (route.type === 'admin-login-audit-list') {
        await withJsonError(reply, async () => {
          const searchParams = parseUrlSearchParams(request.url)
          const { page, perPage } = toPagination(
            readSearchParam(searchParams, 'page'),
            readSearchParam(searchParams, 'perPage'),
            20,
            100,
          )
          const auditPage = await dependencies.loginAuditService.list({
            page,
            perPage,
            outcome: readSearchParam(searchParams, 'outcome'),
            search: readSearchParam(searchParams, 'search'),
          })
          await reply.code(200).send({ data: auditPage })
        })
        return
      }

      if (route.type === 'admin-login-audit-purge') {
        await withJsonError(reply, async () => {
          const retentionDays = await dependencies.appSettingsService.getLoginAuditRetentionDays()
          if (retentionDays === 0) {
            throw new AppError(400, 'LOGIN_AUDIT_PURGE_DISABLED', 'Periodic deletion is disabled (retention is 0).')
          }
          const cutoff = retentionCutoffIso(retentionDays)
          const deleted = await dependencies.loginAuditService.purgeExpired(cutoff)
          await reply.code(200).send({ data: { deleted, retentionDays, cutoff } })
        })
        return
      }

      if (route.type === 'admin-settings') {
        await withJsonError(reply, async () => {
          const settings = await dependencies.appSettingsService.listSettings()
          await reply.code(200).send({ data: settings })
        })
        return
      }

      if (route.type === 'admin-settings-update') {
        await withJsonError(reply, async () => {
          const userId = requireAuthenticatedUserId(reply)
          const body = parseRequestJsonBody(request.body)
          const values = (body.settings ?? {}) as Record<string, unknown>
          if (!values || typeof values !== 'object' || Array.isArray(values)) {
            throw new AppError(400, 'SETTING_VALUE_INVALID', 'Request body must contain a "settings" object.')
          }
          const updated = await dependencies.appSettingsService.updateSettings(values, userId)
          await reply.code(200).send({ data: updated })
        })
        return
      }

      if (route.type === 'admin-sso-get') {
        await withJsonError(reply, async () => {
          await reply.code(200).send({ data: await dependencies.ssoConfigService.getAdminView() })
        })
        return
      }

      if (route.type === 'admin-sso-update') {
        await withJsonError(reply, async () => {
          const view = await dependencies.ssoConfigService.update(
            parseRequestJsonBody(request.body),
            requireAuthenticatedUserId(reply),
          )
          await reply.code(200).send({ data: view })
        })
        return
      }

      if (route.type === 'admin-sso-idp-preview') {
        await withJsonError(reply, async () => {
          const body = parseRequestJsonBody(request.body)
          const preview = await dependencies.ssoConfigService.previewIdpMetadata({ url: body.url, xml: body.xml })
          await reply.code(200).send({ data: preview })
        })
        return
      }

      if (route.type === 'admin-sso-sp-keypair') {
        await withJsonError(reply, async () => {
          const view = await dependencies.ssoConfigService.generateSpKeyPair(requireAuthenticatedUserId(reply))
          await reply.code(200).send({ data: view })
        })
        return
      }

      if (route.type === 'assignment-preset-list') {
        await withJsonError(reply, async () => {
          const userId = requireAuthenticatedUserId(reply)
          const searchParams = parseUrlSearchParams(request.url)
          const presets = await dependencies.assignmentPresetService.listPresets(
            userId,
            readSearchParam(searchParams, 'templateId'),
          )
          await reply.code(200).send({ data: presets })
        })
        return
      }

      if (route.type === 'assignment-preset-create') {
        await withJsonError(reply, async () => {
          const userId = requireAuthenticatedUserId(reply)
          const body = parseRequestJsonBody(request.body)
          const preset = await dependencies.assignmentPresetService.createPreset(userId, {
            templateId: body.templateId,
            name: body.name,
            isPublic: body.isPublic,
            assignments: body.assignments,
          })
          await reply.code(201).send({ data: preset })
        })
        return
      }

      if (route.type === 'assignment-preset-update') {
        await withJsonError(reply, async () => {
          const userId = requireAuthenticatedUserId(reply)
          const isAdmin = await dependencies.directoryService.isUserAdmin(userId)
          const body = parseRequestJsonBody(request.body)
          const preset = await dependencies.assignmentPresetService.updatePreset(
            route.presetId,
            userId,
            isAdmin,
            {
              name: body.name,
              isPublic: body.isPublic,
              assignments: body.assignments,
            },
          )
          await reply.code(200).send({ data: preset })
        })
        return
      }

      if (route.type === 'assignment-preset-delete') {
        await withJsonError(reply, async () => {
          const userId = requireAuthenticatedUserId(reply)
          const isAdmin = await dependencies.directoryService.isUserAdmin(userId)
          await dependencies.assignmentPresetService.deletePreset(route.presetId, userId, isAdmin)
          await reply.code(200).send({ data: { deleted: route.presetId } })
        })
        return
      }

      if (route.type === 'profile-get') {
        await withJsonError(reply, async () => {
          const userId = requireAuthenticatedUserId(reply)
          const preferences = await dependencies.userProfileService.getPreferences(userId)
          await reply.code(200).send({ data: preferences })
        })
        return
      }

      if (route.type === 'profile-update') {
        await withJsonError(reply, async () => {
          const userId = requireAuthenticatedUserId(reply)
          const body = parseRequestJsonBody(request.body)
          const preferences = await dependencies.userProfileService.updatePreferences(userId, {
            themeName: body.themeName,
            themeMode: body.themeMode,
            locale: body.locale,
          })
          await reply.code(200).send({ data: preferences })
        })
        return
      }

      if (route.type === 'admin-user-profile-update') {
        await withJsonError(reply, async () => {
          const body = parseRequestJsonBody(request.body)
          const status = typeof body.status === 'string' ? body.status : 'active'
          if (status !== 'active') {
            assertNotOwnAccount(reply, [route.userId])
          }
          await dependencies.adminUsersService.updateUserProfile(route.userId, {
            first_name: typeof body.first_name === 'string' ? body.first_name : '',
            last_name: typeof body.last_name === 'string' ? body.last_name : '',
            email: typeof body.email === 'string' ? body.email : '',
            title: typeof body.title === 'string' ? body.title : '',
            department: typeof body.department === 'string' ? body.department : '',
            status,
          })
          await reply.code(200).send({ success: true })
        })
        return
      }

      if (route.type === 'admin-user-role-update') {
        await withJsonError(reply, async () => {
          const body = parseRequestJsonBody(request.body)
          await dependencies.adminUsersService.updateUserRole(
            requireAuthenticatedUserId(reply),
            route.userId,
            body.role,
          )
          await reply.code(200).send({ success: true })
        })
        return
      }

      if (route.type === 'admin-user-status-update') {
        await withJsonError(reply, async () => {
          assertNotOwnAccount(reply, [route.userId])
          const body = parseRequestJsonBody(request.body)
          await dependencies.adminUsersService.updateUserStatus(
            route.userId,
            typeof body.status === 'string' ? body.status : 'active',
          )
          await reply.code(200).send({ success: true })
        })
        return
      }

      if (route.type === 'admin-user-status-toggle') {
        await withJsonError(reply, async () => {
          assertNotOwnAccount(reply, [route.userId])
          await dependencies.adminUsersService.toggleUserStatus(route.userId)
          await reply.code(200).send({ success: true })
        })
        return
      }

      if (route.type === 'admin-user-archive') {
        await withJsonError(reply, async () => {
          assertNotOwnAccount(reply, [route.userId])
          await dependencies.adminUsersService.archiveUser(route.userId)
          await reply.code(200).send({ success: true })
        })
        return
      }

      if (route.type === 'admin-user-avatar-delete') {
        await withJsonError(reply, async () => {
          await dependencies.adminUsersService.deleteUserAvatar(route.userId)
          await reply.code(200).send({ success: true })
        })
        return
      }

      if (route.type === 'admin-user-tag-assignments') {
        await withJsonError(reply, async () => {
          const body = parseRequestJsonBody(request.body)
          const targetIds = Array.isArray(body.targetIds)
            ? body.targetIds.filter((item): item is string => typeof item === 'string')
            : []
          await dependencies.adminUsersService.setUserTagAssignments(route.userId, route.tagTypeKey, targetIds)
          await reply.code(200).send({ success: true })
        })
        return
      }

      if (route.type === 'admin-users-bulk-tag-assign') {
        await withJsonError(reply, async () => {
          const body = parseRequestJsonBody(request.body)
          const userIds = Array.isArray(body.userIds)
            ? body.userIds.filter((item): item is string => typeof item === 'string')
            : []
          const tagIds = Array.isArray(body.tagIds)
            ? body.tagIds.filter((item): item is string => typeof item === 'string')
            : []
          const tagTypeKey = typeof body.tagTypeKey === 'string' ? body.tagTypeKey : ''
          const operation = body.operation === 'remove' ? 'remove' : 'add'

          await dependencies.adminUsersService.updateTagsForUsers(userIds, tagTypeKey, tagIds, operation)
          await reply.code(200).send({ success: true })
        })
        return
      }

      if (route.type === 'admin-users-bulk-archive') {
        await withJsonError(reply, async () => {
          const body = parseRequestJsonBody(request.body)
          const userIds = Array.isArray(body.userIds)
            ? body.userIds.filter((item): item is string => typeof item === 'string')
            : []
          assertNotOwnAccount(reply, userIds)
          await dependencies.adminUsersService.archiveUsers(userIds)
          await reply.code(200).send({ success: true })
        })
        return
      }

      if (route.type === 'admin-users-bulk-status-toggle') {
        await withJsonError(reply, async () => {
          const body = parseRequestJsonBody(request.body)
          const userIds = Array.isArray(body.userIds)
            ? body.userIds.filter((item): item is string => typeof item === 'string')
            : []
          assertNotOwnAccount(reply, userIds)
          await dependencies.adminUsersService.toggleUsersStatus(userIds)
          await reply.code(200).send({ success: true })
        })
        return
      }

      if (route.type === 'admin-tag-entity-create') {
        await withJsonError(reply, async () => {
          const body = parseRequestJsonBody(request.body)
          const entity = await dependencies.adminUsersService.createTagEntity(route.tagTypeKey, {
            name: typeof body.name === 'string' ? body.name : '',
            slug: typeof body.slug === 'string' ? body.slug : '',
            description: typeof body.description === 'string' ? body.description : '',
            isActive: body.isActive !== false,
          })
          await reply.code(201).send({ data: entity })
        })
        return
      }

      if (route.type === 'admin-tag-entity-update') {
        await withJsonError(reply, async () => {
          const body = parseRequestJsonBody(request.body)
          const entity = await dependencies.adminUsersService.updateTagEntity(route.tagTypeKey, route.tagId, {
            name: typeof body.name === 'string' ? body.name : '',
            slug: typeof body.slug === 'string' ? body.slug : '',
            description: typeof body.description === 'string' ? body.description : '',
            isActive: body.isActive !== false,
          })
          await reply.code(200).send({ data: entity })
        })
        return
      }

      if (route.type === 'admin-tag-entity-delete') {
        await withJsonError(reply, async () => {
          await dependencies.adminUsersService.archiveTagEntity(route.tagTypeKey, route.tagId)
          await reply.code(200).send({ success: true })
        })
        return
      }

      if (route.type === 'workflow-instance-list') {
        await withJsonError(reply, async () => {
          const userId = requireAuthenticatedUserId(reply)
          const query = request.query as Record<string, string>
          const { limit, offset } = parseLimitOffset(query.limit ?? '50', query.offset ?? '0', 50, 200)
          const result = await dependencies.workflowInstanceService.listAccessibleInstancesForUser(userId, limit, offset)
          await reply.code(200).send(result)
        })
        return
      }

      if (route.type === 'workflow-instance-create') {
        await withJsonError(reply, async () => {
          const userId = requireAuthenticatedUserId(reply)
          const payload = parseRequestJsonBody(request.body)
          const created = await dependencies.workflowInstanceService.createInstance(userId, {
            template_id: typeof payload.template_id === 'string' ? payload.template_id : '',
            assignments: payload.assignments,
          })
          await reply.code(201).send({ data: created })
        })
        return
      }

      if (route.type === 'workflow-instance-view' || route.type === 'workflow-instance-print') {
        await withJsonError(reply, async () => {
          const userId = requireAuthenticatedUserId(reply)
          const view = await dependencies.workflowInstanceService.getAccessibleInstanceView(route.instanceId, userId)
          await reply.code(200).send({ data: view })
        })
        return
      }

      if (route.type === 'workflow-instance-draft') {
        await withJsonError(reply, async () => {
          const userId = requireAuthenticatedUserId(reply)
          const body = parseRequestJsonBody(request.body)
          // Without a formData wrapper the body itself is the form.
          const isWrapped = typeof body.formData === 'object' && body.formData !== null && !Array.isArray(body.formData)
          const view = await dependencies.workflowInstanceService.saveDraft(
            route.instanceId,
            userId,
            isWrapped ? (body.formData as Record<string, unknown>) : body,
            isWrapped ? readExpectedDateUpdated(body) : undefined,
          )
          await reply.code(200).send({ data: view })
        })
        return
      }

      if (route.type === 'workflow-instance-transition') {
        await withJsonError(reply, async () => {
          const userId = requireAuthenticatedUserId(reply)
          const body = parseRequestJsonBody(request.body)
          const formData =
            typeof body.formData === 'object' && body.formData !== null && !Array.isArray(body.formData)
              ? (body.formData as Record<string, unknown>)
              : undefined
          const targetStateIndex =
            typeof body.targetStateIndex === 'number' || typeof body.targetStateIndex === 'string'
              ? Number(body.targetStateIndex)
              : undefined
          const comment = typeof body.comment === 'string' ? body.comment : undefined
          const roleName = typeof body.roleName === 'string' ? body.roleName : undefined
          const view = await dependencies.workflowInstanceService.transitionInstance(
            route.instanceId,
            userId,
            route.action,
            {
              formData,
              targetStateIndex,
              comment,
              roleName,
              expectedDateUpdated: readExpectedDateUpdated(body),
            },
          )
          await reply.code(200).send({ data: view })
        })
        return
      }

      if (route.type === 'workflow-instance-comments-list') {
        await withJsonError(reply, async () => {
          const userId = requireAuthenticatedUserId(reply)
          const comments = await dependencies.commentService.listComments(route.instanceId, userId)
          await reply.code(200).send({ data: comments })
        })
        return
      }

      if (route.type === 'workflow-instance-comment-create') {
        await withJsonError(reply, async () => {
          const userId = requireAuthenticatedUserId(reply)
          const body = parseRequestJsonBody(request.body)
          const created = await dependencies.commentService.postComment(route.instanceId, userId, body.body)
          await reply.code(201).send({ data: created })
        })
        return
      }

      if (route.type === 'workflow-instance-files-upload') {
        await withJsonError(reply, async () => {
          const userId = requireAuthenticatedUserId(reply)
          const uploadedFiles: File[] = []

          for await (const part of request.parts()) {
            if (part.type !== 'file') {
              continue
            }

            if (part.fieldname !== 'files') {
              continue
            }

            if (uploadedFiles.length >= 20) {
              throw new AppError(400, 'TOO_MANY_FILES', 'A maximum of 20 files can be uploaded in a single request.')
            }

            const fileBuffer = await part.toBuffer()
            uploadedFiles.push(new File([new Uint8Array(fileBuffer)], part.filename, { type: part.mimetype }))
          }

          const view = await dependencies.workflowFileService.uploadFilesToField(
            route.instanceId,
            userId,
            route.fieldKey,
            uploadedFiles,
          )
          await reply.code(200).send({ data: view })
        })
        return
      }

      if (route.type === 'template-list') {
        await withJsonError(reply, async () => {
          const searchParams = parseUrlSearchParams(request.url)
          const { page, perPage } = toPagination(readSearchParam(searchParams, 'page'), readSearchParam(searchParams, 'perPage'), 20, 100)
          await reply.code(200).send(await dependencies.templateReadService.listTemplates({
            page, perPage, search: readSearchParam(searchParams, 'search'),
          }))
        })
        return
      }

      if (route.type === 'template-detail') {
        await withJsonError(reply, async () => {
          await reply.code(200).send({ data: await dependencies.templateReadService.getTemplate(route.templateId) })
        })
        return
      }

      if (route.type === 'template-editor') {
        await withJsonError(reply, async () => {
          await reply.code(200).send({ data: await dependencies.templateReadService.getTemplateForEditing(route.templateId) })
        })
        return
      }

      if (route.type === 'template-create') {
        await withJsonError(reply, async () => {
          const userId = requireAuthenticatedUserId(reply)
          const payload = parseRequestJsonBody(request.body)
          const created = await dependencies.workflowInstanceService.createTemplate(userId, {
            templateRawSchema: payload.templateRawSchema,
            permissionSchema: payload.permissionSchema,
            title: typeof payload.title === 'string' ? payload.title : undefined,
            description: typeof payload.description === 'string' ? payload.description : undefined,
          })
          await reply.code(201).send({ data: created })
        })
        return
      }

      if (route.type === 'template-version-publish') {
        await withJsonError(reply, async () => {
          const userId = requireAuthenticatedUserId(reply)
          const payload = parseRequestJsonBody(request.body)
          const version = await dependencies.workflowInstanceService.publishTemplateVersion(userId, route.templateId, {
            expectedCurrentVersionId: typeof payload.expectedCurrentVersionId === 'string' ? payload.expectedCurrentVersionId : '',
            templateRawSchema: payload.templateRawSchema,
            permissionSchema: payload.permissionSchema,
            title: typeof payload.title === 'string' ? payload.title : undefined,
            description: typeof payload.description === 'string' ? payload.description : undefined,
          })
          await reply.code(201).send({ data: version })
        })
        return
      }

      if (route.type === 'workflow-instance-file-delete') {
        await withJsonError(reply, async () => {
          const userId = requireAuthenticatedUserId(reply)
          await dependencies.workflowFileService.discardStagedFile(
            route.instanceId,
            userId,
            route.fieldKey,
            route.fileId,
          )
          await reply.code(204).send()
        })
        return
      }

      if (route.type === 'workflow-instance-file-download') {
        try {
          const userId = requireAuthenticatedUserId(reply)
          const authorizedFile = await dependencies.workflowFileService.authorizeFileDownload(
            route.instanceId,
            userId,
            route.fieldKey,
            route.fileId,
            readSearchParam(parseUrlSearchParams(request.url), 'preview') === '1',
          )

          await dependencies.proxyService.proxyRequest(
            request,
            reply,
            {
              label: 'workflow-file-download',
              targetBaseUrl: dependencies.config.filesUpstream,
              authMode: 'admin',
              upstreamPath: authorizedFile.upstreamPath,
            },
            {
              responseHeaders: {
                'Cache-Control': 'private, no-store, max-age=0, must-revalidate',
                Pragma: 'no-cache',
                Expires: '0',
                Vary: 'Cookie, Authorization',
              },
            },
          )
        } catch (error) {
          reply
            .header('Cache-Control', 'private, no-store, max-age=0, must-revalidate')
            .header('Pragma', 'no-cache')
            .header('Expires', '0')
            .header('Vary', 'Cookie, Authorization')

          if (isAppError(error) && isWorkflowFileBrowserNavigation(request)) {
            if (error.statusCode === 401 || error.statusCode === 403) {
              await reply.redirect('/workflow-file-access-denied', 302)
              return
            }
          }

          if (reply.sent) {
            throw error
          }

          if (isAppError(error)) {
            await reply.code(error.statusCode).send({
              error: error.code,
              message: error.message,
              details: error.details,
            })
            return
          }

          throw error
        }
        return
      }

      if (route.type === 'avatar-upload') {
        await withJsonError(reply, async () => {
          const uploadedFile = await request.file()
          if (!uploadedFile) {
            throw new AppError(400, 'MISSING_FILE', 'Missing uploaded file.')
          }

          const fileBuffer = await uploadedFile.toBuffer()
          const normalizedFile = new File([new Uint8Array(fileBuffer)], uploadedFile.filename, {
            type: uploadedFile.mimetype,
          })

          const result = await dependencies.avatarService.uploadUserAvatar(route.userId, normalizedFile)
          dependencies.directoryService.invalidateUsersCache()
          await reply.code(200).send(result)
        })
        return
      }

      if (route.type === 'user-avatar') {
        await withJsonError(reply, async () => {
          requireAuthenticatedUserId(reply)

          // The file always comes from the user record, so this route can
          // never serve anything other than that user's profile picture.
          const fileId = await readUserAvatarFileId(dependencies.directusUsersClient, route.userId)
          if (!fileId) {
            throw new AppError(404, 'AVATAR_NOT_FOUND', 'This user has no profile picture.')
          }

          await dependencies.proxyService.proxyRequest(
            request,
            reply,
            {
              label: 'user-avatar',
              targetBaseUrl: dependencies.config.filesUpstream,
              authMode: 'admin',
              upstreamPath: `/assets/${encodeURIComponent(fileId)}`,
            },
            {
              responseHeaders: {
                'Cache-Control': 'private, max-age=86400',
                'X-Content-Type-Options': 'nosniff',
                Vary: 'Cookie',
              },
            },
          )
        })
        return
      }

      await withJsonError(reply, async () => {
        await dependencies.proxyService.proxyRequest(request, reply, route)
      })
    },
  })
}
