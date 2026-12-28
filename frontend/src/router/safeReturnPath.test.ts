import { describe, expect, it } from 'vitest'
import { safeReturnPath } from './safeReturnPath'

describe('safeReturnPath', () => {
  it.each([
    [null, '/'],
    [undefined, '/'],
    ['', '/'],
    ['/tasks', '/tasks'],
    ['  /tasks  ', '/tasks'],
    ['/form-view/instance/abc?x=1', '/form-view/instance/abc?x=1'],
    ['https://evil.example/phish', '/'],
    ['//evil.example/phish', '/'],
    ['/\\evil.example', '/'],
    ['/foo\\bar', '/'],
    ['javascript:alert(1)', '/'],
    ['/tasks\n', '/tasks'],
    ['/ta\tsks', '/'],
    ['/login', '/'],
    ['/login?return=/tasks', '/'],
    ['/login-audit', '/login-audit'],
  ])('%j -> %j', (input, expected) => {
    expect(safeReturnPath(input)).toBe(expected)
  })

  it('uses the provided fallback', () => {
    expect(safeReturnPath('https://evil.example', '/tasks')).toBe('/tasks')
  })
})
