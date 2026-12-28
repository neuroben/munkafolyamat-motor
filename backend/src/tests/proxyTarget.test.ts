import http from 'node:http'
import type { AddressInfo } from 'node:net'
import Fastify, { type FastifyInstance } from 'fastify'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { DeclarativeRoutePolicyResolver } from '../modules/proxy/routePolicy.js'
import { ProxyService } from '../modules/proxy/proxyService.js'
import { removeCookie } from '../shared/cookies.js'
import { buildUpstreamUrl } from '../shared/url.js'

interface RecordedRequest {
  url: string | undefined
  cookie: string | undefined
}

const listen = async (server: http.Server): Promise<number> => {
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  return (server.address() as AddressInfo).port
}

const createRecordingServer = (requests: RecordedRequest[], body: string): http.Server =>
  http.createServer((request, response) => {
    requests.push({ url: request.url, cookie: request.headers.cookie })
    request.resume()
    response.end(body)
  })

describe('proxy target', () => {
  let app: FastifyInstance
  let directus: http.Server
  let foreign: http.Server
  let appPort: number
  let foreignPort: number
  let directusRequests: RecordedRequest[]
  let foreignRequests: RecordedRequest[]

  // Raw http.request on purpose: fetch and app.inject normalize the path
  // before it is sent, an attacker's client does not.
  const send = (path: string, options: { method?: string; cookie?: string; body?: string } = {}): Promise<string> =>
    new Promise((resolve, reject) => {
      const request = http.request(
        {
          host: '127.0.0.1',
          port: appPort,
          path,
          method: options.method ?? 'GET',
          headers: options.cookie ? { cookie: options.cookie } : {},
        },
        (response) => {
          const chunks: Buffer[] = []
          response.on('data', (chunk: Buffer) => chunks.push(chunk))
          response.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')))
          response.on('error', reject)
        },
      )
      request.on('error', reject)
      request.end(options.body)
    })

  beforeEach(async () => {
    directusRequests = []
    foreignRequests = []
    directus = createRecordingServer(directusRequests, 'directus')
    foreign = createRecordingServer(foreignRequests, 'foreign')
    const directusUrl = `http://127.0.0.1:${await listen(directus)}`
    foreignPort = await listen(foreign)

    const resolver = new DeclarativeRoutePolicyResolver(['/cms', '/directus'].map((prefix) => ({
      prefix,
      label: prefix,
      targetBaseUrl: directusUrl,
      authMode: 'none' as const,
      stripPrefixValue: prefix,
    })))
    const proxyService = new ProxyService(
      { getAdminAuthorizationHeader: async () => 'Bearer admin', invalidate: () => {} },
      'formworkflow_session',
    )

    app = Fastify()
    app.addContentTypeParser('*', (_request, payload, done) => done(null, payload))
    app.all('/*', async (request, reply) => {
      const route = resolver.resolve(request.url, request.method)
      if (route.type !== 'proxy') {
        return reply.code(404).send()
      }
      await proxyService.proxyRequest(request, reply, route)
    })
    await app.listen({ port: 0, host: '127.0.0.1' })
    appPort = (app.server.address() as AddressInfo).port
  })

  afterEach(async () => {
    await app.close()
    await Promise.all([directus, foreign].map((server) => new Promise((resolve) => server.close(resolve))))
  })

  it.each([
    ['double slash', (host: string) => `/cms//${host}/secret`],
    ['second prefix', (host: string) => `/directus//${host}/secret`],
    ['backslash', (host: string) => `/cms/\\${host}/secret`],
    ['many slashes', (host: string) => `/cms////${host}/secret`],
    ['credentials', (host: string) => `/cms//user@${host}/secret`],
    ['absolute URL', (host: string) => `/cms/http://${host}/secret`],
  ])('never leaves the configured upstream: %s', async (_name, buildPath) => {
    const path = buildPath(`127.0.0.1:${foreignPort}`)

    await expect(send(path)).resolves.toBe('directus')
    await expect(send(path, { method: 'POST', body: 'payload' })).resolves.toBe('directus')

    expect(foreignRequests).toEqual([])
    expect(directusRequests).toHaveLength(2)
  })

  it('forwards ordinary paths and query strings unchanged', async () => {
    await send('/cms/server/ping')
    await send('/directus/items/a%20b?filter=x%2Fy&limit=1')
    await send('/cms/')

    expect(directusRequests.map((request) => request.url)).toEqual([
      '/server/ping',
      '/items/a%20b?filter=x%2Fy&limit=1',
      '/',
    ])
  })

  it('withholds the application session but keeps the cookies of Directus Studio', async () => {
    await send('/cms/users/me', {
      cookie: 'directus_session_token=studio; formworkflow_session=secret; other=1',
    })
    await send('/cms/users/me', { cookie: 'formworkflow_session=secret' })

    expect(directusRequests[0]?.cookie).toBe('directus_session_token=studio; other=1')
    expect(directusRequests[1]?.cookie).toBeUndefined()
  })
})

describe('buildUpstreamUrl', () => {
  it('refuses a path that would change the host', () => {
    for (const path of ['@evil.example/x', '.evil.example/x', 'evil.example/x', '']) {
      expect(() => buildUpstreamUrl('http://directus', path)).toThrow('The proxy path must start with a slash.')
    }
  })
})

describe('removeCookie', () => {
  it('drops every occurrence of the exact name only', () => {
    expect(removeCookie('sid=1; sid2=2;sid=3; a=sid=4', 'sid')).toBe('sid2=2; a=sid=4')
    expect(removeCookie('sid=1', 'sid')).toBe('')
    expect(removeCookie('', 'sid')).toBe('')
  })
})
