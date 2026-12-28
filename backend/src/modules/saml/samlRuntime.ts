import { SamlClient } from './samlClient.js'
import type { SamlConfig } from './samlConfig.js'

export interface SamlRuntimeState {
  config: SamlConfig
  client: SamlClient
}

export interface SamlRuntimeSource {
  get(): Promise<SamlRuntimeState>
}

export const staticSamlRuntime = (config: SamlConfig, client: SamlClient = new SamlClient(config)): SamlRuntimeSource => {
  const state = { config, client }
  return { get: async () => state }
}

const RELOAD_INTERVAL_MS = 60 * 1000

/**
 * Holds the SAML client for the current configuration. The configuration is
 * read again once a minute (other API instances may have saved it) and right
 * after a local save. The client is rebuilt only when the configuration
 * changed, because it keeps the pending request ids in memory.
 */
export class ReloadingSamlRuntime implements SamlRuntimeSource {
  private state: SamlRuntimeState | null = null
  private fingerprint = ''
  private loadedAt = 0
  private pending: Promise<SamlRuntimeState> | null = null

  constructor(
    private readonly loadConfig: () => Promise<SamlConfig>,
    private readonly createClient: (config: SamlConfig) => SamlClient = (config) => new SamlClient(config),
    private readonly now: () => number = Date.now,
  ) {}

  async get(): Promise<SamlRuntimeState> {
    if (this.state && this.now() - this.loadedAt < RELOAD_INTERVAL_MS) {
      return this.state
    }

    this.pending ??= this.reload().finally(() => {
      this.pending = null
    })
    return this.pending
  }

  invalidate(): void {
    this.loadedAt = 0
  }

  private async reload(): Promise<SamlRuntimeState> {
    let config: SamlConfig
    try {
      config = await this.loadConfig()
    } catch (error) {
      // Keep serving the last good configuration if the store is unavailable.
      if (this.state) {
        console.warn(`[saml] Reloading the SSO configuration failed: ${error instanceof Error ? error.message : String(error)}`)
        this.loadedAt = this.now()
        return this.state
      }

      throw error
    }

    const fingerprint = JSON.stringify(config)
    if (!this.state || fingerprint !== this.fingerprint) {
      this.state = { config, client: this.createClient(config) }
      this.fingerprint = fingerprint
    }

    this.loadedAt = this.now()
    return this.state
  }
}
