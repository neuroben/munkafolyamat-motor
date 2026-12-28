import { matchRoutes } from 'react-router'
import { describe, expect, it } from 'vitest'
import { paths, ROUTE_PATTERNS } from './paths'

describe('paths', () => {
  it('builds parameterized paths', () => {
    expect(paths.templateEdit('abc')).toBe('/template/abc')
    expect(paths.templatePermissions(7)).toBe('/template/7/permission')
    expect(paths.templateView('abc')).toBe('/form-view/template/abc')
    expect(paths.instanceView('i-1')).toBe('/form-view/instance/i-1')
    expect(paths.instancePrint('i-1')).toBe('/form-view/instance/i-1/print')
  })

  it('encodes unsafe characters in params', () => {
    expect(paths.instanceView('a/b c')).toBe('/form-view/instance/a%2Fb%20c')
  })

  it.each([undefined, null, '', '   '])('rejects a missing param (%s) instead of producing a broken URL', (value) => {
    expect(() => paths.instanceView(value as unknown as string)).toThrow(/instanceId/)
  })

  it('builds the start path with or without a template', () => {
    expect(paths.instanceStart()).toBe('/instance/start')
    expect(paths.instanceStart('')).toBe('/instance/start')
    expect(paths.instanceStart('tpl-1')).toBe('/instance/start/tpl-1')
  })

  it('builds login URLs', () => {
    expect(paths.login()).toBe('/login')
    expect(paths.login({ returnPath: '/' })).toBe('/login')
    expect(paths.login({ returnPath: '/tasks?x=1' })).toBe('/login?return=%2Ftasks%3Fx%3D1')
    expect(paths.login({ loggedOut: true })).toBe('/login?loggedOut=1')
  })
})

describe('route pattern ranking', () => {
  const routes = Object.entries(ROUTE_PATTERNS).map(([id, path]) => ({ id, path }))
  const matchId = (pathname: string) => matchRoutes(routes, pathname)?.at(-1)?.route.id

  it.each([
    ['/form-view/instance/42', 'instanceView'],
    ['/form-view/instance/42/print', 'instancePrint'],
    ['/form-view/template/abc', 'templateView'],
    ['/form-view/abc', 'legacyTemplateView'],
    ['/template/new', 'templateNew'],
    ['/template/abc', 'templateEdit'],
    ['/instance/start', 'instanceStart'],
    ['/instance/start/abc', 'instanceStartForTemplate'],
  ])('%s -> %s', (pathname, expected) => {
    expect(matchId(pathname)).toBe(expected)
  })
})
