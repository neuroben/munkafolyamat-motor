import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { connect } from 'node:net'
import type { FastifyInstance } from 'fastify'
import { buildApp } from '../app/buildApp.js'
import type { AppConfig } from '../shared/config.js'

// Live-infrastructure SAML login loop. Requires dev containers:
// Directus :8055, Redis :6379, mock-idp :8089. Skips gracefully otherwise.

const REPO_ROOT = resolve(process.cwd(), '..')
const DIRECTUS_URL = process.env.DIRECTUS_TEST_URL ?? 'http://localhost:8055'
const MOCK_IDP_URL = process.env.MOCK_IDP_TEST_URL ?? 'http://localhost:8089'
const REDIS_URL = process.env.REDIS_TEST_URL ?? 'redis://localhost:6379'

const loadDotEnv = (): Record<string, string> => {
  try {
    const lines = readFileSync(resolve(REPO_ROOT, '.env'), 'utf8').split('\n')
    const env: Record<string, string> = {}
    for (const line of lines) {
      const match = line.match(/^\s*([^#=\s][^=]*?)\s*=\s*(.*)\s*$/)
      if (match?.[1]) {
        env[match[1].trim()] = (match[2] ?? '').trim().replace(/^["']|["']$/g, '')
      }
    }
    return env
  } catch {
    return {}
  }
}

const canReachTcp = (host: string, port: number, timeoutMs = 1500): Promise<boolean> =>
  new Promise((resolvePromise) => {
    const socket = connect(port, host)
    const done = (result: boolean): void => {
      socket.destroy()
      resolvePromise(result)
    }
    const timer = setTimeout(() => done(false), timeoutMs)
    timer.unref?.()
    socket.once('connect', () => {
      clearTimeout(timer)
      done(true)
    })
    socket.once('error', () => {
      clearTimeout(timer)
      done(false)
    })
  })

const probeInfra = async (): Promise<boolean> => {
  try {
    const ping = await fetch(`${DIRECTUS_URL}/server/ping`)
    if (!ping.ok) {
      return false
    }

    const metadata = await fetch(`${MOCK_IDP_URL}/simplesaml/saml2/idp/metadata.php`)
    if (!metadata.ok) {
      return false
    }

    return canReachTcp('127.0.0.1', 6379)
  } catch {
    return false
  }
}

const INFRA_UP = await probeInfra()
if (!INFRA_UP) {
  console.warn('[saml-loop] Live infra unavailable, skipping SAML loop tests.')
}

class CookieJar {
  private readonly jar = new Map<string, string>()

  store(response: Response): void {
    const raw = response.headers.getSetCookie ? response.headers.getSetCookie() : []
    for (const cookie of raw) {
      const pair = cookie.split(';')[0] ?? ''
      const index = pair.indexOf('=')
      if (index > 0) {
        this.jar.set(pair.slice(0, index).trim(), pair.slice(index + 1).trim())
      }
    }
  }

  header(): Record<string, string> {
    if (this.jar.size === 0) {
      return {}
    }

    return {
      Cookie: [...this.jar.entries()].map(([key, value]) => `${key}=${value}`).join('; '),
    }
  }
}

const fetchManual = async (url: string, init?: RequestInit, jar?: CookieJar): Promise<Response> => {
  const response = await fetch(url, { ...init, redirect: 'manual', headers: { ...init?.headers, ...jar?.header() } })
  jar?.store(response)
  return response
}

const absoluteUrl = (location: string | null, base: string): string => {
  if (!location) {
    throw new Error('Expected a redirect location but got none.')
  }

  return new URL(location, base).toString()
}

describe.skipIf(!INFRA_UP)('SAML login loop (live infra)', () => {
  let app: FastifyInstance
  let adminToken = ''

  beforeAll(async () => {
    const dotenv = loadDotEnv()
    process.env.SAML_ENABLED = 'true'
    process.env.SAML_IDP_METADATA_PATH = resolve(REPO_ROOT, 'mock-idp/metadata/idp-metadata.xml')

    const config: AppConfig = {
      port: 8080,
      directusUrl: DIRECTUS_URL,
      filesUpstream: DIRECTUS_URL,
      directusToken: '',
      directusAdminEmail: dotenv.ADMIN_EMAIL ?? '',
      directusAdminPassword: dotenv.ADMIN_PASSWORD ?? '',
      superadminEmail: '',
      superadminPassword: '',
      corsOrigins: ['http://localhost:8088'],
      redisUrl: REDIS_URL,
      sessionCookieName: 'formworkflow_session_test',
      sessionTtlSeconds: 3600,
      sessionCookieSecure: false,
      sessionCookieSameSite: 'lax',
      sessionCookiePath: '/',
      profilePictureFolderName: 'profilepictures',
      sessionCookieDomain: '',
      loginAuditRetentionDaysDefault: 365,
    }

    app = await buildApp({ config })

    const login = await fetch(`${DIRECTUS_URL}/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: config.directusAdminEmail, password: config.directusAdminPassword }),
    })
    const payload = (await login.json()) as { data?: { access_token?: string } }
    adminToken = payload.data?.access_token ?? ''
    expect(adminToken).not.toBe('')
  }, 60000)

  afterAll(async () => {
    await app.close()
  })

  it('serves SP metadata', async () => {
    const response = await app.inject({ method: 'GET', url: '/api/auth/saml/metadata' })

    expect(response.statusCode).toBe(200)
    expect(response.headers['content-type']).toContain('application/xml')
    expect(response.body).toContain('entityID="http://localhost:8088/api/auth/saml/metadata"')
  })

  it('redirects the login endpoint to the mock IdP', async () => {
    const response = await app.inject({ method: 'GET', url: '/api/auth/saml/login?return=/tasks' })

    expect(response.statusCode).toBe(302)
    const location = response.headers.location ?? ''
    expect(location).toContain(`${MOCK_IDP_URL}/simplesaml/`)
    expect(location).toContain('SAMLRequest=')
    expect(location).toMatch(/RelayState=[A-Za-z0-9_-]+/)
  })

  const extractSamlForm = (html: string): { samlResponse: string; relayState: string } | null => {
    const samlMatch = html.match(/name="SAMLResponse"\s+value="([^"]+)"/)
      ?? html.match(/value="([^"]+)"[^>]*name="SAMLResponse"/)
    if (!samlMatch?.[1]) {
      return null
    }

    const relayMatch = html.match(/name="RelayState"\s+value="([^"]*)"/)
    return { samlResponse: samlMatch[1], relayState: relayMatch?.[1] ?? '' }
  }

  const loginAsMockUser = async (
    username: string,
    password: string,
    returnPath: string,
    extraParams = '',
  ): Promise<{ redirect: string; sessionCookie: string; setCookieHeader: string }> => {
    const jar = new CookieJar()

    const loginResponse = await app.inject({ method: 'GET', url: `/api/auth/saml/login?return=${returnPath}${extraParams}` })
    expect(loginResponse.statusCode).toBe(302)
    let location = absoluteUrl(loginResponse.headers.location ?? null, DIRECTUS_URL)

    for (let step = 0; step < 8; step += 1) {
      const response = await fetchManual(location, {}, jar)
      const next = response.headers.get('location')

      if (response.status === 200) {
        const html = await response.text()
        const samlForm = extractSamlForm(html)
        if (samlForm) {
          const acsResult = await submitAcs(samlForm.samlResponse, samlForm.relayState || returnPath)
          return {
            redirect: acsResult.redirect,
            sessionCookie: acsResult.sessionCookie,
            setCookieHeader: acsResult.setCookieHeader,
          }
        }

        const formMatch = html.match(/<form[^>]*action="([^"]+)"/)
        const formAction = formMatch?.[1] ? absoluteUrl(formMatch[1], location) : location
        const hasUserField = /name="username"/.test(html)
        if (!hasUserField) {
          throw new Error(`Unexpected IdP page without credentials form at ${location}.`)
        }

        const credentials = new URLSearchParams({ username, password })
        for (const hidden of html.matchAll(/<input[^>]*name="([^"]+)"[^>]*value="([^"]*)"/g)) {
          if (!['username', 'password'].includes(hidden[1] ?? '') && !credentials.has(hidden[1] ?? '')) {
            credentials.set(hidden[1] ?? '', hidden[2] ?? '')
          }
        }

        const posted = await fetchManual(formAction, {
          method: 'POST',
          headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
          body: credentials.toString(),
        }, jar)

        const postedLocation = posted.headers.get('location')
        if (postedLocation) {
          location = absoluteUrl(postedLocation, formAction)
          continue
        }

        const postedHtml = await posted.text()
        const postedForm = extractSamlForm(postedHtml)
        if (postedForm) {
          const acsResult = await submitAcs(postedForm.samlResponse, postedForm.relayState || returnPath)
          return {
            redirect: acsResult.redirect,
            sessionCookie: acsResult.sessionCookie,
            setCookieHeader: acsResult.setCookieHeader,
          }
        }

        throw new Error(`IdP credentials POST returned status ${posted.status} without redirect or SAML form.`)
      }

      if (next) {
        location = absoluteUrl(next, location)
        continue
      }

      throw new Error(`IdP flow stalled with status ${response.status} at ${location}.`)
    }

    throw new Error('IdP flow did not produce a SAMLResponse.')
  }

  const submitAcs = async (samlResponse: string, relayState: string): Promise<{ redirect: string; sessionCookie: string; setCookieHeader: string }> => {
    const body = new URLSearchParams({ SAMLResponse: samlResponse, RelayState: relayState }).toString()
    const acsResponse = await app.inject({
      method: 'POST',
      url: '/api/auth/saml/acs',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      payload: body,
    })

    expect(acsResponse.statusCode).toBe(302)
    const setCookie = acsResponse.headers['set-cookie']
    const cookieValue = Array.isArray(setCookie) ? setCookie[0] ?? '' : String(setCookie ?? '')
    expect(cookieValue).toContain('formworkflow_session_test=')

    return {
      redirect: acsResponse.headers.location ?? '',
      sessionCookie: cookieValue.split(';')[0] ?? '',
      setCookieHeader: cookieValue,
    }
  }

  it('completes a full login loop for a seeded user', async () => {
    const { redirect, sessionCookie, setCookieHeader } = await loginAsMockUser('anna', 'anna1234', '/tasks')

    expect(redirect).toBe('http://localhost:8088/tasks')
    expect(setCookieHeader).toContain('Max-Age=')

    const me = await app.inject({ method: 'GET', url: '/api/auth/me', headers: { Cookie: sessionCookie } })
    expect(me.statusCode).toBe(200)
    const mePayload = me.json() as { authenticated?: boolean; userId?: string }
    expect(mePayload.authenticated).toBe(true)

    const userId = mePayload.userId ?? ''
    expect(userId).not.toBe('')

    const userResponse = await fetch(`${DIRECTUS_URL}/users/${encodeURIComponent(userId)}?fields=id,email,external_identifier`, {
      headers: { Authorization: `Bearer ${adminToken}` },
    })
    expect(userResponse.status).toBe(200)
    const userPayload = (await userResponse.json()) as {
      data?: { email?: string; external_identifier?: string }
    }
    expect(userPayload.data?.email).toBe('kovacs.anna@demo.hu')
    expect(userPayload.data?.external_identifier).toBe('kovacs.anna@demo.hu')
  }, 60000)

  it('jit-provisions an unknown mock user on first login', async () => {
    const { sessionCookie } = await loginAsMockUser('ferenc', 'ferenc1234', '/tasks')

    const me = await app.inject({ method: 'GET', url: '/api/auth/me', headers: { Cookie: sessionCookie } })
    expect(me.statusCode).toBe(200)
    const mePayload = me.json() as { authenticated?: boolean; userId?: string }
    expect(mePayload.authenticated).toBe(true)

    const userId = mePayload.userId ?? ''
    expect(userId).not.toBe('')

    const userResponse = await fetch(`${DIRECTUS_URL}/users/${encodeURIComponent(userId)}?fields=id,email,external_identifier`, {
      headers: { Authorization: `Bearer ${adminToken}` },
    })
    expect(userResponse.status).toBe(200)
    const userPayload = (await userResponse.json()) as {
      data?: { email?: string; external_identifier?: string }
    }
    expect(userPayload.data?.email).toBe('nagy.ferenc@demo.hu')
    expect(userPayload.data?.external_identifier).toBe('nagy.ferenc@demo.hu')
  }, 60000)

  it('issues a browser-session cookie without remember-me and clears it on logout', async () => {
    const { redirect, sessionCookie, setCookieHeader } = await loginAsMockUser('anna', 'anna1234', '/', '&remember=0&force=1')

    expect(redirect).toBe('http://localhost:8088/')
    expect(setCookieHeader).not.toContain('Max-Age=')

    const logout = await app.inject({ method: 'POST', url: '/api/auth/logout', headers: { Cookie: sessionCookie } })
    expect(logout.statusCode).toBe(200)
    expect(logout.json()).toMatchObject({ authenticated: false, userId: null })

    const me = await app.inject({ method: 'GET', url: '/api/auth/me', headers: { Cookie: sessionCookie } })
    expect(me.statusCode).toBe(200)
    expect(me.json()).toMatchObject({ authenticated: false, userId: null })
  }, 60000)

  it('gives a regular user templates without permission data', async () => {
    const { sessionCookie } = await loginAsMockUser('anna', 'anna1234', '/tasks')
    const headers = { Cookie: sessionCookie }

    const me = await app.inject({ method: 'GET', url: '/api/auth/me', headers })
    expect(me.json()).toMatchObject({ authenticated: true, role: 'user', capabilities: [] })

    const anonymous = await app.inject({ method: 'GET', url: '/api/templates' })
    expect(anonymous.statusCode).toBe(401)

    const list = await app.inject({ method: 'GET', url: '/api/templates', headers })
    expect(list.statusCode).toBe(200)
    const templates = list.json().data as Array<{ id: string }>
    expect(templates.length).toBeGreaterThan(0)

    const templateId = templates[0]?.id ?? ''
    const detail = await app.inject({ method: 'GET', url: `/api/templates/${templateId}`, headers })
    expect(detail.statusCode).toBe(200)
    expect(detail.json().data.raw_schema_version.template_raw_schema.roles.length).toBeGreaterThan(0)
    expect(detail.body).not.toContain('field_rules')
    expect(detail.body).not.toContain('permission_schema')

    const editor = await app.inject({ method: 'GET', url: `/api/templates/${templateId}/editor`, headers })
    expect(editor.statusCode).toBe(403)
    expect(editor.json()).toMatchObject({ error: 'EDITOR_REQUIRED' })

    const unknown = await app.inject({ method: 'GET', url: '/api/templates/not-a-template', headers })
    expect(unknown.statusCode).toBe(404)

    const proxy = await app.inject({ method: 'GET', url: '/api/directus/items/template', headers })
    expect(proxy.statusCode).toBe(404)
  }, 60000)

  it('applies the editor role on the next request', async () => {
    const { sessionCookie } = await loginAsMockUser('anna', 'anna1234', '/tasks')
    const headers = { Cookie: sessionCookie }
    const userId = (await app.inject({ method: 'GET', url: '/api/auth/me', headers })).json().userId as string
    const setRole = (role: string) => fetch(`${DIRECTUS_URL}/users/${encodeURIComponent(userId)}`, {
      method: 'PATCH',
      headers: { Authorization: `Bearer ${adminToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ app_role: role }),
    })

    const templates = (await app.inject({ method: 'GET', url: '/api/templates', headers })).json().data as Array<{ id: string }>
    const editorUrl = `/api/templates/${templates[0]?.id ?? ''}/editor`

    expect((await setRole('editor')).status).toBe(200)

    try {
      const me = await app.inject({ method: 'GET', url: '/api/auth/me', headers })
      expect(me.json()).toMatchObject({ role: 'editor', capabilities: ['templates:edit'] })

      const editor = await app.inject({ method: 'GET', url: editorUrl, headers })
      expect(editor.statusCode).toBe(200)
      expect(editor.json().data.raw_schema_version).toHaveProperty('permission_schema')

      const adminList = await app.inject({ method: 'GET', url: '/api/admin/users', headers })
      expect(adminList.statusCode).toBe(403)
    } finally {
      await setRole('user')
    }

    const afterRevoke = await app.inject({ method: 'GET', url: editorUrl, headers })
    expect(afterRevoke.statusCode).toBe(403)
  }, 60000)
})
