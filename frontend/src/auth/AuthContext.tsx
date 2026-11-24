/**
 * Authentication context.
 * Loads the signed-in user from the stored token, exposes login/logout and a `can(permission)` check.
 */
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react'
import { api, setSessionExpiredHandler, tokens } from '../api/client'
import type { User } from '../api/types'
import type { Permission } from '../config/app'

interface AuthState {
  user: User | null
  loading: boolean
  login: (email: string, password: string) => Promise<void>
  logout: () => void
  can: (permission: Permission) => boolean
}

const AuthContext = createContext<AuthState | null>(null)

/** Provides the auth state to the whole app. */
export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null)
  const [loading, setLoading] = useState(() => !!tokens.access)

  // Drops the tokens and the current user.
  const logout = useCallback(() => { tokens.clear(); setUser(null) }, [])

  // On start: register the session-expired handler and restore the user from a stored token.
  useEffect(() => {
    setSessionExpiredHandler(logout)
    if (!tokens.access) return
    api.get<User>('/auth/me').then((response) => setUser(response.data)).catch(() => tokens.clear()).finally(() => setLoading(false))
  }, [logout])

  // Signs in with email/password and stores the returned tokens.
  const login = useCallback(async (email: string, password: string) => {
    const response = await api.post('/auth/login', { email, password })
    tokens.set(response.data.access_token, response.data.refresh_token)
    setUser(response.data.user)
  }, [])

  // True when the current user holds the given permission.
  const can = useCallback((permission: Permission) => !!user?.permissions.includes(permission), [user])
  const value = useMemo(() => ({ user, loading, login, logout, can }), [user, loading, login, logout, can])
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}

/** Reads the auth state; must be used inside AuthProvider. */
// eslint-disable-next-line react/only-export-components
export function useAuth() {
  const context = useContext(AuthContext)
  if (!context) throw new Error('useAuth outside AuthProvider')
  return context
}
