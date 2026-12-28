import { InMemoryCacheProvider, SAML, ValidateInResponseTo, generateServiceProviderMetadata, type Profile } from '@node-saml/node-saml'
import { AppError } from '../../shared/errors.js'
import type { SamlConfig } from './samlConfig.js'

export interface SamlLoginRequest {
  url: string
}

export interface ValidatedSamlProfile {
  profile: Profile
}

const requireSamlReady = (config: SamlConfig): void => {
  if (!config.enabled) {
    throw new AppError(404, 'SAML_DISABLED', 'SAML login is not enabled.')
  }

  if (!config.idpCert || !config.idpSsoUrl) {
    throw new AppError(500, 'SAML_IDP_NOT_CONFIGURED', 'SAML identity provider is not configured.')
  }
}

export class SamlClient {
  private standardSaml: SAML | null = null
  private forcedSaml: SAML | null = null
  private initialized = false
  // Shared by both clients: the response is checked by the standard one, also
  // when the forced one sent the request.
  private readonly requestIds = new InMemoryCacheProvider()

  constructor(private readonly config: SamlConfig, saml?: SAML) {
    if (saml) {
      this.standardSaml = saml
      this.forcedSaml = saml
      this.initialized = true
    }
  }

  private createSaml(forceAuthn: boolean): SAML | null {
    if (!this.config.enabled || !this.config.idpCert) {
      return null
    }

    return new SAML({
      callbackUrl: this.config.spAcsUrl,
      entryPoint: this.config.idpSsoUrl,
      issuer: this.config.spEntityId,
      idpCert: this.config.idpCert,
      idpIssuer: this.config.idpEntityId || undefined,
      audience: this.config.spEntityId,
      forceAuthn,
      wantAssertionsSigned: true,
      wantAuthnResponseSigned: true,
      validateInResponseTo: this.config.validateInResponseTo
        ? ValidateInResponseTo.always
        : ValidateInResponseTo.never,
      cacheProvider: this.requestIds,
      ...(this.config.spPrivateKey
        ? {
          privateKey: this.config.spPrivateKey,
          signatureAlgorithm: 'sha256' as const,
          digestAlgorithm: 'sha256' as const,
        }
        : {}),
      ...(this.config.spCertificate ? { publicCert: this.config.spCertificate } : {}),
    })
  }

  private samlFor(forceAuthn: boolean): SAML {
    requireSamlReady(this.config)

    if (!this.initialized) {
      this.standardSaml = this.createSaml(false)
      this.forcedSaml = this.createSaml(true)
      this.initialized = true
    }

    const saml = forceAuthn ? this.forcedSaml : this.standardSaml
    if (!saml) {
      throw new AppError(500, 'SAML_CLIENT_MISCONFIGURED', 'SAML client could not be created.')
    }

    return saml
  }

  async getLoginUrl(relayState: string, forceAuthn: boolean): Promise<SamlLoginRequest> {
    const saml = this.samlFor(forceAuthn)
    const url = await saml.getAuthorizeUrlAsync(relayState, undefined, {})
    return { url }
  }

  async validateResponse(samlResponse: string): Promise<ValidatedSamlProfile> {
    const saml = this.samlFor(false)

    const normalized = samlResponse.trim()
    if (!normalized) {
      throw new AppError(400, 'SAML_RESPONSE_MISSING', 'Missing SAMLResponse.')
    }

    try {
      const { profile } = await saml.validatePostResponseAsync({ SAMLResponse: normalized })
      if (!profile) {
        throw new AppError(401, 'SAML_RESPONSE_INVALID', 'SAML response contained no authenticated profile.')
      }

      return { profile }
    } catch (error) {
      if (error instanceof AppError) {
        throw error
      }

      throw new AppError(401, 'SAML_RESPONSE_INVALID', error instanceof Error ? error.message : 'SAML response validation failed.')
    }
  }

  // Needs only the SP side, so the metadata can be registered at the IdP
  // before SSO is switched on.
  getMetadataXml(): string {
    const signsRequests = this.config.spPrivateKey !== '' && this.config.spCertificate !== ''

    // The private key only tells node-saml that the SP signs its requests,
    // which publishes the certificate; the metadata itself is not signed.
    return generateServiceProviderMetadata({
      issuer: this.config.spEntityId,
      callbackUrl: this.config.spAcsUrl,
      identifierFormat: 'urn:oasis:names:tc:SAML:1.1:nameid-format:emailAddress',
      wantAssertionsSigned: true,
      ...(signsRequests
        ? {
          privateKey: this.config.spPrivateKey,
          publicCerts: this.config.spCertificate,
          signatureAlgorithm: 'sha256' as const,
          digestAlgorithm: 'sha256' as const,
        }
        : {}),
    })
  }
}
