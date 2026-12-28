import { buildApp } from './app/buildApp.js'
import { loadConfig } from './shared/config.js'

const main = async (): Promise<void> => {
  const config = loadConfig()
  const app = await buildApp({ config })

  try {
    await app.listen({
      port: config.port,
      host: '0.0.0.0',
    })

    if (!config.directusToken && !(config.directusAdminEmail && config.directusAdminPassword)) {
      app.log.warn('[proxy] DIRECTUS_TOKEN and admin credentials are missing. Authenticated API proxying may fail.')
    }

    app.log.info(`[proxy] Listening on port ${config.port}`)
    app.log.info(`[proxy] Directus upstream: ${config.directusUrl}`)
    app.log.info(`[proxy] Files upstream: ${config.filesUpstream}`)
  } catch (error) {
    app.log.error(error)
    process.exitCode = 1
    await app.close()
  }
}

void main()
