import { AppError } from '../../shared/errors.js'
import type { SessionCookieService } from '../auth-core/sessionCookieService.js'
import { resolveSamlIdentity, type NormalizedSamlIdentity } from './samlAttributeMap.js'
import type { LoginAuditResolution, LoginAuditService } from './loginAuditService.js'
import type { SamlClient } from './samlClient.js'
import { isSamlReady } from './samlConfig.js'
import type { SamlRuntimeSource } from './samlRuntime.js'
import type { RelayStateStore } from './relayStateStore.js'
import type { SamlUserService } from './samlUserService.js'

export type SamlLoginErrorCode =
  | 'saml_disabled'
  | 'saml_invalid_response'
  | 'saml_missing_identity'
  | 'saml_user_denied'
  | 'saml_upstream_error'
  | 'saml_expired'

export interface SamlLoginOptions {
  remember: boolean
  forceAuthn: boolean
}

export interface SamlLoginResult {
  userId: string
  setCookieHeader: string
  returnPath: string
}

export interface SamlRequestContext {
  ipAddress?: string
  userAgent?: string
}

export interface SamlPublicConfig {
  ssoEnabled: boolean
  ssoButtonLabel: string
}

const RELAY_STATE_TTL_SECONDS = 300

const DENIED_LOGIN_RESOLUTIONS: Record<string, LoginAuditResolution | undefined> = {
  SAML_USER_CONFLICT: 'rejected_conflict',
  SAML_USER_UNKNOWN: 'rejected_unknown',
  SAML_USER_INACTIVE: 'rejected_inactive',
}

export const sanitizeReturnPath = (value: string | null | undefined): string => {
  const trimmed = String(value ?? '').trim()
  if (!trimmed.startsWith('/') || trimmed.startsWith('//')) {
    return '/'
  }

  return trimmed
}

export class SamlService {
  constructor(
    private readonly runtime: SamlRuntimeSource,
    private readonly userService: SamlUserService,
    private readonly sessionCookieService: SessionCookieService,
    private readonly relayStateStore: RelayStateStore,
    private readonly auditService?: LoginAuditService | null,
  ) {}

  /** What the login page needs: whether to offer SSO, and its button text. */
  async getPublicConfig(): Promise<SamlPublicConfig> {
    const { config } = await this.runtime.get()
    return {
      ssoEnabled: isSamlReady(config),
      ssoButtonLabel: config.loginButtonLabel,
    }
  }

  async buildLoginUrl(returnPath: string | null | undefined, options: SamlLoginOptions): Promise<string> {
    const { client } = await this.runtime.get()
    const token = await this.relayStateStore.create(
      { returnPath: sanitizeReturnPath(returnPath), remember: options.remember },
      RELAY_STATE_TTL_SECONDS,
    )
    const { url } = await client.getLoginUrl(token, options.forceAuthn)
    return url
  }

  async getMetadataXml(): Promise<string> {
    const { client } = await this.runtime.get()
    return client.getMetadataXml()
  }

  async consumeLoginResponse(
    samlResponse: string,
    relayState: string | null | undefined,
    requestContext: SamlRequestContext = {},
  ): Promise<SamlLoginResult> {
    const relay = await this.relayStateStore.consume(String(relayState ?? '').trim())
    if (!relay) {
      const failure = new AppError(400, 'SAML_RELAY_EXPIRED', 'The login flow expired or was already used. Start over.')
      await this.recordAttempt({
        outcome: 'error',
        resolution: 'expired_flow',
        errorCode: failure.code,
        errorDetail: failure.message,
        requestContext,
      })
      throw failure
    }

    let profile: Awaited<ReturnType<SamlClient['validateResponse']>>['profile']

    try {
      const { client } = await this.runtime.get()
      ;({ profile } = await client.validateResponse(samlResponse))
    } catch (error) {
      if (error instanceof AppError && error.code === 'SAML_RESPONSE_MISSING') {
        const failure = new AppError(400, 'SAML_RESPONSE_MISSING', 'Missing SAMLResponse.')
        await this.recordAttempt({
          outcome: 'error',
          resolution: 'invalid_response',
          errorCode: failure.code,
          errorDetail: failure.message,
          remember: relay.remember,
          requestContext,
        })
        throw failure
      }

      const detail = error instanceof Error ? error.message : 'SAML response validation failed.'
      const failure = new AppError(401, 'SAML_RESPONSE_INVALID', detail)
      await this.recordAttempt({
        outcome: 'error',
        resolution: 'invalid_response',
        errorCode: failure.code,
        errorDetail: detail,
        remember: relay.remember,
        requestContext,
      })
      throw failure
    }

    const identity = resolveSamlIdentity(profile)
    if (!identity) {
      const failure = new AppError(401, 'SAML_IDENTITY_MISSING', 'SAML response is missing a usable identity (ePPN/e-mail).')
      await this.recordAttempt({
        outcome: 'error',
        resolution: 'invalid_response',
        errorCode: failure.code,
        errorDetail: failure.message,
        remember: relay.remember,
        requestContext,
      })
      throw failure
    }

    let resolved: Awaited<ReturnType<SamlUserService['resolveUserId']>>
    try {
      resolved = await this.userService.resolveUserId(identity)
    } catch (error) {
      const deniedResolution = error instanceof AppError ? DENIED_LOGIN_RESOLUTIONS[error.code] : undefined
      if (error instanceof AppError && deniedResolution) {
        await this.recordAttempt({
          outcome: 'denied',
          resolution: deniedResolution,
          identity,
          errorCode: error.code,
          errorDetail: error.message,
          remember: relay.remember,
          requestContext,
        })
        throw error
      }

      const detail = error instanceof Error ? error.message : 'SAML user resolution failed.'
      const failure = new AppError(502, 'SAML_USER_RESOLUTION_FAILED', detail)
      await this.recordAttempt({
        outcome: 'error',
        resolution: 'resolution_failed',
        identity,
        errorCode: failure.code,
        errorDetail: detail,
        remember: relay.remember,
        requestContext,
      })
      throw failure
    }

    const { setCookieHeader } = await this.sessionCookieService.issueUserSession(resolved.userId, {
      persistent: relay.remember,
    })

    await this.recordAttempt({
      outcome: 'success',
      resolution: resolved.resolution,
      identity,
      userId: resolved.userId,
      remember: relay.remember,
      requestContext,
    })

    return {
      userId: resolved.userId,
      setCookieHeader,
      returnPath: relay.returnPath,
    }
  }

  async buildPostLoginUrl(result: SamlLoginResult): Promise<string> {
    const { config } = await this.runtime.get()
    return `${config.frontendBaseUrl}${result.returnPath}`
  }

  async buildErrorRedirect(code: SamlLoginErrorCode): Promise<string> {
    const { config } = await this.runtime.get()
    return `${config.frontendBaseUrl}/login?error=${code}`
  }

  private async recordAttempt(attempt: {
    outcome: 'success' | 'denied' | 'error'
    resolution: LoginAuditResolution
    identity?: NormalizedSamlIdentity
    userId?: string
    errorCode?: string
    errorDetail?: string
    remember?: boolean
    requestContext: SamlRequestContext
  }): Promise<void> {
    if (!this.auditService) {
      return
    }

    const displayName = attempt.identity
      ? [attempt.identity.lastName, attempt.identity.firstName].filter(Boolean).join(' ').trim()
        || attempt.identity.displayName
      : ''

    await this.auditService.record({
      occurredAt: new Date().toISOString(),
      outcome: attempt.outcome,
      resolution: attempt.resolution,
      eppn: attempt.identity?.eppn,
      email: attempt.identity?.email,
      displayName,
      department: attempt.identity?.department,
      userId: attempt.userId,
      idpEntityId: (await this.runtime.get()).config.idpEntityId,
      errorCode: attempt.errorCode,
      errorDetail: attempt.errorDetail?.slice(0, 500),
      remember: attempt.remember,
      ipAddress: attempt.requestContext.ipAddress,
      userAgent: attempt.requestContext.userAgent,
    })
  }
}
