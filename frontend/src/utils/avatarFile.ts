const ACCEPTED_AVATAR_MIME_TYPES = ['image/jpeg', 'image/png', 'image/webp']

const ACCEPTED_AVATAR_EXTENSIONS = ['.jpg', '.jpeg', '.png', '.webp']

export const isSupportedAvatarFile = (file: Pick<File, 'name' | 'type'>): boolean => {
  if (ACCEPTED_AVATAR_MIME_TYPES.includes(file.type.toLowerCase())) {
    return true
  }

  const lowerName = file.name.toLowerCase()
  return ACCEPTED_AVATAR_EXTENSIONS.some((extension) => lowerName.endsWith(extension))
}
