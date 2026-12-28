import 'fastify'
import type { AuthContext } from '../modules/auth-core/types.js'

declare module 'fastify' {
  interface FastifyRequest {
    authContext: AuthContext
  }
}
