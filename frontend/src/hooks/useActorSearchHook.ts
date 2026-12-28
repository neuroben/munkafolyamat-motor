import { useEffect, useMemo, useState } from 'react'
import { searchUsersByEmail } from '../api/getUsers'
import { User } from '../types'

interface UseActorSearchHookResult {
  usernameQuery: string
  visibleResults: User[]
  selectedActors: User[]
  showDropdown: boolean
  isSearching: boolean
  setUsernameQuery: (value: string) => void
  addActor: (user: User) => void
  removeActor: (actorId: string) => void
}

export const useActorSearchHook = (): UseActorSearchHookResult => {
  const [usernameQuery, setUsernameQuery] = useState<string>('')
  const [searchResults, setSearchResults] = useState<User[]>([])
  const [selectedActors, setSelectedActors] = useState<User[]>([])
  const [isSearching, setIsSearching] = useState<boolean>(false)

  const selectedActorIds = useMemo(() => new Set(selectedActors.map((actor) => actor.id)), [selectedActors])

  useEffect(() => {
    const trimmedQuery = usernameQuery.trim()

    if (trimmedQuery.length < 2) {
      // oxlint-disable-next-line react-hooks/set-state-in-effect -- resetting derived search state when the query becomes too short is an intentional sync effect
      setSearchResults([])
      setIsSearching(false)
      return
    }

    let isCancelled = false
    setIsSearching(true)

    const runSearch = async (): Promise<void> => {
      try {
        const users = await searchUsersByEmail(trimmedQuery, 10)

        if (!isCancelled) {
          setSearchResults(users)
        }
      } catch {
        if (!isCancelled) {
          setSearchResults([])
        }
      } finally {
        if (!isCancelled) {
          setIsSearching(false)
        }
      }
    }

    void runSearch()

    return () => {
      isCancelled = true
    }
  }, [usernameQuery])

  const addActor = (user: User): void => {
    if (selectedActorIds.has(user.id)) {
      setUsernameQuery('')
      setSearchResults([])
      return
    }

    setSelectedActors((prev) => [...prev, user])
    setUsernameQuery('')
    setSearchResults([])
  }

  const removeActor = (actorId: string): void => {
    setSelectedActors((prev) => prev.filter((actor) => actor.id !== actorId))
  }

  const visibleResults = searchResults.filter((user) => !selectedActorIds.has(user.id))
  const showDropdown = usernameQuery.trim().length >= 2

  return {
    usernameQuery,
    visibleResults,
    selectedActors,
    showDropdown,
    isSearching,
    setUsernameQuery,
    addActor,
    removeActor
  }
}
