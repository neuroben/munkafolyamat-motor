import http from 'node:http'
import https from 'node:https'
import { Readable } from 'node:stream'
import type { FastifyReply, FastifyRequest } from 'fastify'
import { removeCookie } from '../../shared/cookies.js'
import { AppError } from '../../shared/errors.js'
import { isHopByHopHeader, readHeaderValue } from '../../shared/headers.js'
import { buildUpstreamUrl } from '../../shared/url.js'
import type { DirectusTokenProvider } from '../directus/directusTokenProvider.js'
import type { ProxyAuthMode } from './routePolicy.js'

/**
 * Fastify parses JSON bodies. Written out again they can differ in length from
 * what the client sent, so the caller has to correct the Content-Length.
 */
const serializeParsedBody = (body: unknown): unknown => {
  const isParsedJson = typeof body === 'object' && body !== null
    && !(body instanceof Uint8Array) && !(body instanceof Readable)
  return isParsedJson ? JSON.stringify(body) : body
}

export class ProxyService {
  constructor(
    private readonly tokenProvider: DirectusTokenProvider,
    private readonly sessionCookieName: string,
  ) {}

  async proxyRequest(
    request: FastifyRequest,
    reply: FastifyReply,
    route: { targetBaseUrl: string; upstreamPath: string; authMode: ProxyAuthMode; label: string },
    options: { responseHeaders?: Record<string, string> } = {},
  ): Promise<void> {
    const targetUrl = buildUpstreamUrl(route.targetBaseUrl, route.upstreamPath)
    const transport = targetUrl.protocol === 'https:' ? https : http
    const { headers, usedAdminAuthorization } = await this.buildUpstreamHeaders(request, targetUrl, route.authMode)
    const requestBody = serializeParsedBody(request.body)
    if (requestBody !== request.body && headers['content-length'] !== undefined) {
      headers['content-length'] = String(Buffer.byteLength(requestBody as string))
    }

    reply.hijack()

    await new Promise<void>((resolve, reject) => {
      let settled = false

      const finish = (callback: (error?: Error) => void) => (error?: Error) => {
        if (settled) {
          return
        }

        settled = true
        callback(error)
      }

      const proxyRequest = transport.request(
        targetUrl,
        {
          method: request.method,
          headers,
        },
        (proxyResponse) => {
          if (usedAdminAuthorization && proxyResponse.statusCode === 401) {
            this.tokenProvider.invalidate()
          }

          for (const [name, value] of Object.entries(proxyResponse.headers)) {
            if (value == null || isHopByHopHeader(name)) {
              continue
            }

            reply.raw.setHeader(name, value)
          }

          Object.entries(options.responseHeaders ?? {}).forEach(([name, value]) => {
            reply.raw.setHeader(name, value)
          })

          reply.raw.statusCode = proxyResponse.statusCode ?? 502
          proxyResponse.pipe(reply.raw)
          proxyResponse.on('end', finish(() => resolve()))
          proxyResponse.on('error', finish((error) => reject(error ?? new Error('Proxy response failed.'))))
        },
      )

      proxyRequest.on('error', finish((error) => reject(error ?? new Error('Proxy request failed.'))))
      request.raw.on('error', finish((error) => reject(error ?? new Error('Client request failed.'))))
      request.raw.on('aborted', () => proxyRequest.destroy(new Error('Client aborted request.')))
      reply.raw.on('close', finish(() => resolve()))

      if (request.method === 'GET' || request.method === 'HEAD') {
        proxyRequest.end()
        return
      }

      if (Buffer.isBuffer(requestBody) || typeof requestBody === 'string' || requestBody instanceof Uint8Array) {
        proxyRequest.end(requestBody)
        return
      }

      if (requestBody instanceof Readable) {
        requestBody.on('error', finish((error) => reject(error ?? new Error('Request body stream failed.'))))
        requestBody.pipe(proxyRequest)
        return
      }

      request.raw.pipe(proxyRequest)
    }).catch((error) => {
      throw new AppError(
        502,
        'PROXY_REQUEST_FAILED',
        `${route.label} proxy request failed: ${error instanceof Error ? error.message : String(error)}`,
      )
    })
  }

  private async buildUpstreamHeaders(
    request: FastifyRequest,
    targetUrl: URL,
    authMode: ProxyAuthMode,
  ): Promise<{ headers: Record<string, string>; usedAdminAuthorization: boolean }> {
    const headers: Record<string, string> = {}

    for (const [name, rawValue] of Object.entries(request.headers)) {
      if (!rawValue || isHopByHopHeader(name)) {
        continue
      }

      if (authMode === 'admin' && name.toLowerCase() === 'authorization') {
        continue
      }

      // The application session is ours alone. Directus never needs it, its
      // own Studio cookies are passed on.
      if (name.toLowerCase() === 'cookie') {
        const upstreamCookies = removeCookie(readHeaderValue(rawValue), this.sessionCookieName)
        if (upstreamCookies) {
          headers[name] = upstreamCookies
        }
        continue
      }

      headers[name] = readHeaderValue(rawValue)
    }

    headers.host = readHeaderValue(request.headers.host) || targetUrl.host
    headers['x-real-ip'] = readHeaderValue(request.headers['x-real-ip']) || request.ip || request.socket.remoteAddress || ''
    headers['x-forwarded-for'] =
      readHeaderValue(request.headers['x-forwarded-for']) || request.ip || request.socket.remoteAddress || ''
    headers['x-forwarded-proto'] =
      readHeaderValue(request.headers['x-forwarded-proto']) ||
      request.protocol ||
      ((request.socket as { encrypted?: boolean }).encrypted ? 'https' : 'http')
    headers['x-forwarded-host'] = readHeaderValue(request.headers['x-forwarded-host']) || headers.host
    headers['x-forwarded-port'] = readHeaderValue(request.headers['x-forwarded-port']) || ''

    let usedAdminAuthorization = false

    if (authMode === 'admin') {
      const authorizationHeader = await this.tokenProvider.getAdminAuthorizationHeader()
      if (authorizationHeader) {
        headers.authorization = authorizationHeader
        usedAdminAuthorization = true
      }
    }

    return { headers, usedAdminAuthorization }
  }
}
