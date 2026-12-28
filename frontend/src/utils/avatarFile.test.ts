import { describe, expect, it } from 'vitest'
import { isSupportedAvatarFile } from './avatarFile'

describe('isSupportedAvatarFile', () => {
  it('accepts jpeg, png and webp images', () => {
    expect(isSupportedAvatarFile({ name: 'photo.jpg', type: 'image/jpeg' })).toBe(true)
    expect(isSupportedAvatarFile({ name: 'photo.jpeg', type: 'image/jpeg' })).toBe(true)
    expect(isSupportedAvatarFile({ name: 'photo.png', type: 'image/png' })).toBe(true)
    expect(isSupportedAvatarFile({ name: 'photo.webp', type: 'image/webp' })).toBe(true)
  })

  it('rejects phone raw formats and other files', () => {
    expect(isSupportedAvatarFile({ name: 'photo.heic', type: 'image/heic' })).toBe(false)
    expect(isSupportedAvatarFile({ name: 'photo.heif', type: '' })).toBe(false)
    expect(isSupportedAvatarFile({ name: 'doc.pdf', type: 'application/pdf' })).toBe(false)
  })

  it('falls back to the file extension when the mime type is missing', () => {
    expect(isSupportedAvatarFile({ name: 'photo.PNG', type: '' })).toBe(true)
    expect(isSupportedAvatarFile({ name: 'photo', type: '' })).toBe(false)
  })
})
