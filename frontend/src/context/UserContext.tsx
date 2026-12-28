import { createContext, useState, useEffect, ReactNode } from 'react'
import { getCurrentSession, type CurrentSession } from '../api/authSession'
import { ensureDirectoryLoaded, ensureUsersLoaded, USERS_BY_ID, reloadDirectory } from '../api/getUsers'
import { Capability, User, UserContextType } from '../types'

// oxlint-disable-next-line react-refresh/only-export-components
export const UserContext = createContext<UserContextType | undefined>(undefined)

interface UserProviderProps {
  children: ReactNode
}

export function UserProvider({ children }: UserProviderProps) {
  const [currentUserId, setCurrentUserId] = useState<string | null>(null)
  const [capabilities, setCapabilities] = useState<Capability[]>([])
  const [isLoading, setIsLoading] = useState<boolean>(true)
  const [, setDirectoryRevision] = useState<number>(0)

  // The session is the single source of truth for who is signed in and what
  // they may do. Anonymous users are sent to /login by the route guard. The
  // directory needs a session, so it is only loaded after this check: without
  // it, a logout would fail here and never reach the login page.
  const applySession = (session: CurrentSession | null): void => {
    const knownUserId = session && USERS_BY_ID[session.userId] ? session.userId : null

    setCurrentUserId(knownUserId)
    setCapabilities(knownUserId ? session?.capabilities ?? [] : [])

    if (knownUserId) {
      localStorage.setItem('currentUserId', knownUserId)
    } else {
      localStorage.removeItem('currentUserId')
    }
  }

  useEffect(() => {
    const initializeUsers = async (): Promise<void> => {
      setIsLoading(true)
      let session: CurrentSession | null = null

      try {
        session = await getCurrentSession()
        if (session) {
          await ensureUsersLoaded()
        }
        applySession(session)
      } finally {
        setIsLoading(false)
      }

      if (session) {
        void ensureDirectoryLoaded()
      }
    }

    initializeUsers()
  }, [])

  const currentUser: User | null = currentUserId ? USERS_BY_ID[currentUserId] : null

  const refreshDirectory = async (): Promise<void> => {
    const session = await getCurrentSession()
    if (session) {
      await reloadDirectory()
    }

    applySession(session)
    setDirectoryRevision((prev) => prev + 1)
  }

  const value: UserContextType = {
    currentUser,
    currentUserId,
    capabilities,
    refreshDirectory,
    isLoading
  }

  return (
    <UserContext.Provider value={value}>
      {children}
    </UserContext.Provider>
  )
}
