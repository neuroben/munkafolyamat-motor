export interface SessionRecord {
  sessionId: string
  userId?: string
  createdAt: string
  expiresAt: string
  metadata?: Record<string, string>
}

export interface SessionStore {
  get(sessionId: string): Promise<SessionRecord | null>
  set(session: SessionRecord, ttlSeconds?: number): Promise<void>
  delete(sessionId: string): Promise<void>
  touch(sessionId: string, ttlSeconds?: number): Promise<void>
}

export type AuthResolution = 'anonymous' | 'authenticated' | 'invalid' | 'unavailable'

export interface AuthContext {
  resolution: AuthResolution
  sessionId: string | null
  session: SessionRecord | null
  error?: Error
}

export interface AuthContextResolver {
  resolveFromRequest(cookieHeader: string | undefined): Promise<AuthContext>
  clearSession(sessionId: string): Promise<void>
}
