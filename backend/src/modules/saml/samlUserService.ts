import { AppError } from '../../shared/errors.js'
import { assertDirectusOk, type DirectusApiClient } from '../directus/directusApiClient.js'
import type { NormalizedSamlIdentity } from './samlAttributeMap.js'

interface DirectusUserListResponse {
  data?: DirectusSamlUser[]
}

interface DirectusSamlUser {
  id?: string
  email?: string
  first_name?: string
  last_name?: string
  title?: string
  department?: string
  provider?: string
  external_identifier?: string
  status?: string
}

interface DirectusUserMutationResponse {
  data?: {
    id?: string
  }
}

const USER_FIELDS = 'id,email,first_name,last_name,title,department,external_identifier,status'

const assertUserActive = (user: DirectusSamlUser): void => {
  if (user.status !== 'active') {
    throw new AppError(403, 'SAML_USER_INACTIVE', 'This account is not active. Contact an administrator.')
  }
}

export type SamlUserResolutionKind = 'matched' | 'claimed' | 'jit_created'

export interface SamlResolvedUser {
  userId: string
  resolution: SamlUserResolutionKind
}

export type JitProvisioningProvider = () => boolean | Promise<boolean>

export class SamlUserService {
  constructor(
    private readonly apiClient: DirectusApiClient,
    private readonly jitProvisioning: boolean | JitProvisioningProvider,
  ) {}

  private async isJitProvisioningEnabled(): Promise<boolean> {
    if (typeof this.jitProvisioning === 'function') {
      return (await this.jitProvisioning()) === true
    }

    return this.jitProvisioning
  }

  async resolveUserId(identity: NormalizedSamlIdentity): Promise<SamlResolvedUser> {
    const byExternalId = await this.findUser({
      'filter[external_identifier][_eq]': identity.eppn,
    })

    if (byExternalId?.id) {
      assertUserActive(byExternalId)
      await this.syncProfile(byExternalId.id, byExternalId, identity)
      return { userId: byExternalId.id, resolution: 'matched' }
    }

    const byEmail = await this.findUser({
      'filter[email][_eq]': identity.email,
    })

    if (byEmail?.id) {
      assertUserActive(byEmail)
      await this.claimExternalBinding(byEmail.id, byEmail, identity)
      const refreshed = await this.findUser({
        'filter[external_identifier][_eq]': identity.eppn,
      })
      const current = refreshed ?? byEmail
      await this.syncProfile(byEmail.id, current, identity)
      return { userId: byEmail.id, resolution: 'claimed' }
    }

    if (!(await this.isJitProvisioningEnabled())) {
      throw new AppError(403, 'SAML_USER_UNKNOWN', 'This account is not provisioned. Contact an administrator.')
    }

    const userId = await this.createUser(identity)
    return { userId, resolution: 'jit_created' }
  }

  // NOTE: the external binding uses external_identifier only. Setting a
  // custom `provider` requires a Directus license (v12 Core tier rejects it),
  // so Shibboleth bindings stay on the default provider.
  private async claimExternalBinding(
    userId: string,
    current: DirectusSamlUser,
    identity: NormalizedSamlIdentity,
  ): Promise<void> {
    const currentExternalId = current.external_identifier?.trim() ?? ''
    if (currentExternalId) {
      if (currentExternalId !== identity.eppn) {
        throw new AppError(403, 'SAML_USER_CONFLICT', 'This e-mail is already bound to a different external identity.')
      }

      return
    }

    const response = await this.apiClient.request(`/users/${encodeURIComponent(userId)}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ external_identifier: identity.eppn }),
    })
    await assertDirectusOk(response, 'Failed to bind SAML identity to user')
  }

  private async findUser(filter: Record<string, string>): Promise<DirectusSamlUser | null> {
    const payload = await this.apiClient.readJson<DirectusUserListResponse>(
      '/users',
      { query: { ...filter, fields: USER_FIELDS, limit: 1 } },
      'Failed to resolve SAML user',
    )

    return payload.data?.[0] ?? null
  }

  private async syncProfile(
    userId: string,
    current: DirectusSamlUser,
    identity: NormalizedSamlIdentity,
  ): Promise<void> {
    const patch: Record<string, string> = {}

    if (identity.firstName && identity.firstName !== (current.first_name ?? '')) {
      patch.first_name = identity.firstName
    }

    if (identity.lastName && identity.lastName !== (current.last_name ?? '')) {
      patch.last_name = identity.lastName
    }

    if (identity.department && identity.department !== (current.department ?? '')) {
      patch.department = identity.department
    }

    if (Object.keys(patch).length === 0) {
      return
    }

    const response = await this.apiClient.request(`/users/${encodeURIComponent(userId)}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(patch),
    })
    await assertDirectusOk(response, 'Failed to sync SAML user profile')
  }

  private async createUser(identity: NormalizedSamlIdentity): Promise<string> {
    const response = await this.apiClient.request('/users', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: identity.email,
        first_name: identity.firstName,
        last_name: identity.lastName,
        title: '',
        department: identity.department,
        status: 'active',
        external_identifier: identity.eppn,
      }),
    })
    await assertDirectusOk(response, 'Failed to provision SAML user')

    const payload = (await response.json()) as DirectusUserMutationResponse
    const userId = payload.data?.id?.trim() ?? ''

    if (!userId) {
      throw new AppError(502, 'SAML_USER_CREATE_FAILED', 'SAML user provisioning returned no user id.')
    }

    return userId
  }
}
