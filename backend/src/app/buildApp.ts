import Fastify, { type FastifyInstance } from 'fastify'
import multipart from '@fastify/multipart'
import { loadConfig, type AppConfig } from '../shared/config.js'
import { readHeaderValue } from '../shared/headers.js'
import { AvatarService } from '../modules/admin-users/avatarService.js'
import { AdminAuditService } from '../modules/admin-users/adminAuditService.js'
import { AdminUsersService } from '../modules/admin-users/adminUsersService.js'
import { ActiveUserAuthContextResolver } from '../modules/auth-core/activeUserAuthContextResolver.js'
import { SessionCookieAuthContextResolver } from '../modules/auth-core/authContextResolver.js'
import {
  MemoryLoginAttemptLimiter,
  RedisLoginAttemptLimiter,
  type LoginAttemptLimiter,
} from '../modules/auth-core/loginAttemptLimiter.js'
import { PasswordLoginService } from '../modules/auth-core/passwordLoginService.js'
import { SessionCookieService } from '../modules/auth-core/sessionCookieService.js'
import type { AuthContextResolver, SessionStore } from '../modules/auth-core/types.js'
import { DirectoryService } from '../modules/directory/directoryService.js'
import { createRedisSessionStore } from '../modules/auth-core/redisSessionStore.js'
import { DirectusApiClient } from '../modules/directus/directusApiClient.js'
import { DirectusFilesClient } from '../modules/directus/directusFilesClient.js'
import { CachedDirectusTokenProvider, type DirectusTokenProvider } from '../modules/directus/directusTokenProvider.js'
import { DirectusUsersClient } from '../modules/directus/directusUsersClient.js'
import { registerHttpRoutes } from '../modules/http/routes.js'
import { ProxyService } from '../modules/proxy/proxyService.js'
import { DeclarativeRoutePolicyResolver, type ProxyRoutePolicy, type RoutePolicyResolver } from '../modules/proxy/routePolicy.js'
import { loadSamlConfig } from '../modules/saml/samlConfig.js'
import { MemoryRelayStateStore, RedisRelayStateStore, type RelayStateStore } from '../modules/saml/relayStateStore.js'
import { ReloadingSamlRuntime } from '../modules/saml/samlRuntime.js'
import { SamlService } from '../modules/saml/samlService.js'
import { SsoConfigService } from '../modules/saml/ssoConfigService.js'
import { SamlUserService } from '../modules/saml/samlUserService.js'
import { LoginAuditService } from '../modules/saml/loginAuditService.js'
import { AssignmentPresetService } from '../modules/assignments/assignmentPresetService.js'
import { CommentService } from '../modules/comments/commentService.js'
import { UserProfileService } from '../modules/profile/userProfileService.js'
import { AppSettingsService } from '../modules/settings/appSettingsService.js'
import { TemplateReadService } from '../modules/workflow/templateReadService.js'
import { WorkflowFileService } from '../modules/workflow/workflowFileService.js'
import { WorkflowInstanceService } from '../modules/workflow/workflowInstanceService.js'

class NoopSessionStore implements SessionStore {
  async get(): Promise<null> {
    return null
  }

  async set(): Promise<void> {}

  async delete(): Promise<void> {}

  async touch(): Promise<void> {}
}

export interface AppDependencies {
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
  directusTokenProvider: DirectusTokenProvider
  samlService: SamlService
  ssoConfigService: SsoConfigService
  passwordLoginService: PasswordLoginService
  loginAuditService: LoginAuditService
  appSettingsService: AppSettingsService
  assignmentPresetService: AssignmentPresetService
  commentService: CommentService
  userProfileService: UserProfileService
  close: () => Promise<void>
}

const resolveAllowedOrigin = (configuredOrigins: string[], requestOrigin: string): string => {
  if (configuredOrigins.length === 0 || configuredOrigins.includes('*')) {
    return '*'
  }

  if (requestOrigin && configuredOrigins.includes(requestOrigin)) {
    return requestOrigin
  }

  return configuredOrigins[0] ?? '*'
}

const createRoutePolicyResolver = (config: AppConfig): RoutePolicyResolver => {
  const proxyPolicies: ProxyRoutePolicy[] = [
    {
      prefix: '/cms',
      label: 'cms',
      targetBaseUrl: config.directusUrl,
      authMode: 'none',
      stripPrefixValue: '/cms',
    },
    {
      prefix: '/directus',
      label: 'directus-alias',
      targetBaseUrl: config.directusUrl,
      authMode: 'none',
      stripPrefixValue: '/directus',
    },
  ]

  return new DeclarativeRoutePolicyResolver(proxyPolicies)
}

const createDefaultDependencies = async (config: AppConfig): Promise<AppDependencies> => {
  const directusTokenProvider = new CachedDirectusTokenProvider({
    directusUrl: config.directusUrl,
    staticToken: config.directusToken,
    adminEmail: config.directusAdminEmail,
    adminPassword: config.directusAdminPassword,
  })

  let close = async (): Promise<void> => {}
  let sessionStore: SessionStore = new NoopSessionStore()
  let relayStateStore: RelayStateStore = new MemoryRelayStateStore()
  let loginAttemptLimiter: LoginAttemptLimiter = new MemoryLoginAttemptLimiter()

  try {
    const redisResources = await createRedisSessionStore(config.redisUrl, config.sessionTtlSeconds)
    sessionStore = redisResources.store
    relayStateStore = new RedisRelayStateStore(redisResources.client)
    loginAttemptLimiter = new RedisLoginAttemptLimiter(redisResources.client)
    close = async () => {
      await redisResources.client.quit()
    }
  } catch (error) {
    console.warn(
      `[proxy] Redis session store initialization failed: ${error instanceof Error ? error.message : String(error)}`,
    )
  }

  const directusApiClient = new DirectusApiClient(config.directusUrl, directusTokenProvider)
  const directusUsersClient = new DirectusUsersClient(directusApiClient)
  const authContextResolver = new ActiveUserAuthContextResolver(
    new SessionCookieAuthContextResolver(
      sessionStore,
      config.sessionCookieName,
      config.sessionTtlSeconds,
    ),
    (userId) => directusUsersClient.isUserActive(userId),
  )
  const directusFilesClient = new DirectusFilesClient(directusApiClient)
  const directoryService = new DirectoryService(directusApiClient)
  const appSettingsService = new AppSettingsService(directusApiClient, config.loginAuditRetentionDaysDefault)
  const workflowInstanceService = new WorkflowInstanceService(directusApiClient, directoryService, appSettingsService)
  const workflowFileService = new WorkflowFileService(
    workflowInstanceService,
    directusFilesClient,
    directusApiClient,
    'workflow-attachments',
    config.workflowFileStagingTtlSeconds,
  )
  const cleanupTimer = setInterval(() => {
    void workflowFileService.cleanupExpiredStagedFiles().catch((error) => {
      console.warn(`[workflow-files] Staging cleanup failed: ${error instanceof Error ? error.message : String(error)}`)
    })
  }, 60 * 60 * 1000)
  cleanupTimer.unref()
  const runLoginAuditRetention = async (): Promise<void> => {
    try {
      const retentionDays = await appSettingsService.getLoginAuditRetentionDays()
      if (retentionDays === 0) {
        return
      }
      const cutoff = new Date(Date.now() - retentionDays * 24 * 60 * 60 * 1000).toISOString()
      const deleted = await loginAuditService.purgeExpired(cutoff)
      if (deleted > 0) {
        console.info(`[login-audit] Purged ${deleted} expired entries older than ${retentionDays} days.`)
      }
    } catch (error) {
      console.warn(`[login-audit] Retention purge failed: ${error instanceof Error ? error.message : String(error)}`)
    }
  }
  const loginAuditRetentionTimer = setInterval(() => {
    void runLoginAuditRetention()
  }, 24 * 60 * 60 * 1000)
  loginAuditRetentionTimer.unref()
  const loginAuditRetentionBootTimer = setTimeout(() => {
    void runLoginAuditRetention()
  }, 5 * 60 * 1000)
  loginAuditRetentionBootTimer.unref()
  const closeResources = close
  close = async () => {
    clearInterval(cleanupTimer)
    clearInterval(loginAuditRetentionTimer)
    clearTimeout(loginAuditRetentionBootTimer)
    await closeResources()
  }
  const sessionCookieService = new SessionCookieService(sessionStore, config)
  const loginAuditService = new LoginAuditService(directusApiClient)
  const assignmentPresetService = new AssignmentPresetService(directusApiClient)
  const commentService = new CommentService(directusApiClient, workflowInstanceService)
  const userProfileService = new UserProfileService(directusApiClient)
  const ssoConfigService = new SsoConfigService(appSettingsService, loadSamlConfig())
  const samlRuntime = new ReloadingSamlRuntime(() => ssoConfigService.loadEffectiveConfig())
  ssoConfigService.onChange(() => samlRuntime.invalidate())
  const samlUserService = new SamlUserService(
    directusApiClient,
    async () => (await samlRuntime.get()).config.jitProvisioning,
  )
  const samlService = new SamlService(
    samlRuntime,
    samlUserService,
    sessionCookieService,
    relayStateStore,
    loginAuditService,
  )
  const passwordLoginService = new PasswordLoginService(
    { email: config.superadminEmail, password: config.superadminPassword },
    (email) => directusUsersClient.findUserByEmail(email),
    sessionCookieService,
    loginAttemptLimiter,
    loginAuditService,
  )
  const avatarService = new AvatarService(
    directusUsersClient,
    directusFilesClient,
    config.profilePictureFolderName,
  )

  return {
    config,
    authContextResolver,
    routePolicyResolver: createRoutePolicyResolver(config),
    proxyService: new ProxyService(directusTokenProvider, config.sessionCookieName),
    avatarService,
    adminUsersService: new AdminUsersService(
      directusApiClient,
      directoryService,
      (userId) => authContextResolver.forgetUser(userId),
    ),
    adminAuditService: new AdminAuditService(directusApiClient),
    directoryService,
    sessionCookieService,
    samlService,
    ssoConfigService,
    passwordLoginService,
    loginAuditService,
    appSettingsService,
    assignmentPresetService,
    commentService,
    userProfileService,
    directusUsersClient,
    workflowInstanceService,
    workflowFileService,
    templateReadService: new TemplateReadService(directusApiClient),
    directusTokenProvider,
    close,
  }
}

export const buildApp = async (overrides: Partial<AppDependencies> = {}): Promise<FastifyInstance> => {
  const config = overrides.config ?? loadConfig()
  const needsDefaults =
    !overrides.authContextResolver ||
    !overrides.routePolicyResolver ||
    !overrides.proxyService ||
    !overrides.avatarService ||
    !overrides.adminUsersService ||
    !overrides.adminAuditService ||
    !overrides.directoryService ||
    !overrides.sessionCookieService ||
    !overrides.directusUsersClient ||
    !overrides.workflowInstanceService ||
    !overrides.workflowFileService ||
    !overrides.templateReadService ||
    !overrides.directusTokenProvider ||
    !overrides.samlService ||
    !overrides.ssoConfigService ||
    !overrides.passwordLoginService ||
    !overrides.loginAuditService ||
    !overrides.appSettingsService ||
    !overrides.assignmentPresetService ||
    !overrides.commentService ||
    !overrides.userProfileService ||
    !overrides.close
  const defaults = needsDefaults ? await createDefaultDependencies(config) : null
  const dependencies: AppDependencies = {
    ...(defaults ?? {}),
    ...overrides,
    config,
  } as AppDependencies

  const fastify = Fastify({
    logger: process.env.NODE_ENV === 'production',
    bodyLimit: 25 * 1024 * 1024,
  })

  fastify.addContentTypeParser('*', (_request, payload, done) => {
    done(null, payload)
  })

  await fastify.register(multipart)

  fastify.addHook('onSend', async (request, reply, payload) => {
    const requestOrigin = readHeaderValue(request.headers.origin)
    const allowedOrigin = resolveAllowedOrigin(config.corsOrigins, requestOrigin)

    reply.header('Access-Control-Allow-Origin', allowedOrigin)
    reply.header('Vary', 'Origin')
    reply.header('Access-Control-Allow-Methods', 'GET,POST,PATCH,PUT,DELETE,OPTIONS')
    reply.header('Access-Control-Allow-Headers', 'Authorization,Content-Type,X-Requested-With')
    if (allowedOrigin !== '*') {
      reply.header('Access-Control-Allow-Credentials', 'true')
    }

    return payload
  })

  fastify.setErrorHandler(async (error, _request, reply) => {
    if (reply.sent) {
      return
    }

    const errorLike = typeof error === 'object' && error !== null ? error : null

    if (errorLike && 'validation' in errorLike) {
      await reply.code(400).send({
        error: 'BAD_REQUEST',
        message: error instanceof Error ? error.message : 'Validation error',
      })
      return
    }

    if (error instanceof Error && error.name === 'FST_INVALID_MULTIPART_CONTENT_TYPE') {
      await reply.code(415).send({
        error: 'UNSUPPORTED_MEDIA_TYPE',
        message: 'Use multipart/form-data with a file field.',
      })
      return
    }

    const statusCode =
      errorLike && 'statusCode' in errorLike && typeof errorLike.statusCode === 'number'
        ? errorLike.statusCode
        : 500
    await reply.code(statusCode).send({
      error: 'INTERNAL_SERVER_ERROR',
      message: error instanceof Error ? error.message : 'Internal server error',
    })
  })

  await registerHttpRoutes(fastify, dependencies)

  fastify.addHook('onClose', async () => {
    await dependencies.close()
  })

  return fastify
}
