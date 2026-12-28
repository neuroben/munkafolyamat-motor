import { createHash, timingSafeEqual } from 'node:crypto'
import { AppError } from '../../shared/errors.js'
import type { LoginAuditEntry, LoginAuditService } from '../saml/loginAuditService.js'
import type { LoginAttemptLimiter } from './loginAttemptLimiter.js'
import type { SessionCookieService } from './sessionCookieService.js'

export interface SuperadminCredentials {
  email: string
  password: string
}

export interface LocalAccount {
  id: string
  status: string
}

export type LocalAccountLookup = (email: string) => Promise<LocalAccount | null>

export interface PasswordLoginContext {
  ipAddress?: string
  userAgent?: string
}

// Hashing first gives equal-length inputs, so the comparison time does not
// depend on where the values differ or on their length.
const digest = (value: string): Buffer => createHash('sha256').update(value, 'utf8').digest()

const safeEqual = (actual: string, expected: string): boolean => timingSafeEqual(digest(actual), digest(expected))

/**
 * Signs in the superadmin with the e-mail address and password from the
 * environment (SUPERADMIN_EMAIL, SUPERADMIN_PASSWORD). It is the only account
 * with a password in the application, so the IdP connection can be set up,
 * and repaired, from the admin page. Everyone else signs in through SSO.
 */
export class PasswordLoginService {
  private readonly email: string
  private readonly password: string

  constructor(
    credentials: SuperadminCredentials,
    private readonly lookupAccount: LocalAccountLookup,
    private readonly sessionCookieService: SessionCookieService,
    private readonly limiter: LoginAttemptLimiter,
    private readonly auditService?: LoginAuditService | null,
  ) {
    this.email = credentials.email.trim().toLowerCase()
    this.password = credentials.password
  }

  get isEnabled(): boolean {
    return this.email !== '' && this.password !== ''
  }

  async login(
    input: { email?: unknown; password?: unknown; remember?: unknown },
    context: PasswordLoginContext = {},
  ): Promise<{ userId: string; setCookieHeader: string }> {
    if (!this.isEnabled) {
      throw new AppError(404, 'PASSWORD_LOGIN_DISABLED', 'Password sign-in is not configured.')
    }

    const email = typeof input.email === 'string' ? input.email.trim().toLowerCase() : ''
    const password = typeof input.password === 'string' ? input.password : ''
    const remember = input.remember === true
    const limiterKey = `ip:${context.ipAddress || 'unknown'}`
    const audit = (entry: Pick<LoginAuditEntry, 'outcome' | 'resolution'> & Partial<LoginAuditEntry>): Promise<void> =>
      this.record({ email, remember, ipAddress: context.ipAddress, userAgent: context.userAgent, ...entry })

    if (await this.limiter.isBlocked(limiterKey)) {
      await audit({ outcome: 'denied', resolution: 'rejected_rate_limited', errorCode: 'LOGIN_RATE_LIMITED' })
      throw new AppError(429, 'LOGIN_RATE_LIMITED', 'Too many failed sign-in attempts. Try again in 15 minutes.')
    }

    // Both comparisons always run, so a wrong e-mail is not faster to detect.
    const emailMatches = safeEqual(email, this.email)
    const passwordMatches = safeEqual(password, this.password)
    if (!emailMatches || !passwordMatches) {
      await this.limiter.recordFailure(limiterKey)
      await audit({ outcome: 'denied', resolution: 'rejected_credentials', errorCode: 'INVALID_CREDENTIALS' })
      throw new AppError(401, 'INVALID_CREDENTIALS', 'Incorrect e-mail address or password.')
    }

    const account = await this.lookupAccount(this.email)
    if (!account) {
      await audit({ outcome: 'error', resolution: 'resolution_failed', errorCode: 'SUPERADMIN_ACCOUNT_MISSING' })
      throw new AppError(
        503,
        'SUPERADMIN_ACCOUNT_MISSING',
        'The superadmin account does not exist in Directus. It is created on the first start from SUPERADMIN_EMAIL.',
      )
    }

    if (account.status !== 'active') {
      await audit({ outcome: 'denied', resolution: 'rejected_inactive', userId: account.id, errorCode: 'ACCOUNT_INACTIVE' })
      throw new AppError(403, 'ACCOUNT_INACTIVE', 'This account is not active.')
    }

    await this.limiter.reset(limiterKey)
    const { setCookieHeader } = await this.sessionCookieService.issueUserSession(account.id, { persistent: remember })
    await audit({ outcome: 'success', resolution: 'password_login', userId: account.id })

    return { userId: account.id, setCookieHeader }
  }

  private async record(entry: Omit<LoginAuditEntry, 'occurredAt'>): Promise<void> {
    await this.auditService?.record({ occurredAt: new Date().toISOString(), ...entry })
  }
}
