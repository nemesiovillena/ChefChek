'use client';

import React, { createContext, useContext, useState, useEffect, useMemo, ReactNode } from 'react';
import authService, { AuthResponse, LoginCredentials } from '@/services/auth.service';
import { getWebSocketClient, resetWebSocketClient } from '@/lib/websocket-client';
import { stopForeignPushOnLogin, stopPushOnLogout, unsubscribeThisBrowser } from '@/lib/push-device';
import { slugify } from '@/lib/utils';

export interface AuthContextType {
  user: AuthResponse['user'] | null;
  tenantId: string | null;
  tenantSlug: string | null;
  sessionId: string | null;
  isLoading: boolean;
  isAuthenticated: boolean;
  login: (credentials: LoginCredentials) => Promise<AuthResponse['user']>;
  loginSuperadmin: (email: string, password: string) => Promise<void>;
  logout: () => Promise<void>;
  refreshSession: () => Promise<void>;
  /** Re-valida la sesión contra el backend y refresca `user` (p. ej. tras editar el propio perfil). */
  refreshUser: () => Promise<void>;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

interface AuthProviderProps {
  children: ReactNode;
}

export function AuthProvider({ children }: AuthProviderProps) {
  // Server and first client render share the same empty state to avoid
  // hydration mismatches; the persisted session is restored after mount.
  const [user, setUser] = useState<AuthResponse['user'] | null>(null);
  const [tenantId, setTenantId] = useState<string | null>(null);
  const [tenantSlug, setTenantSlug] = useState<string | null>(null);
  const [sessionId, setSessionId] = useState<string | null>(null);
  // Start loading so protected routes don't redirect to /login before the
  // persisted session is restored on mount.
  const [isLoading, setIsLoading] = useState<boolean>(true);

  const isAuthenticated = !!user;

  // WebSocket connection management
  useEffect(() => {
    if (isAuthenticated && sessionId) {
      const wsClient = getWebSocketClient({
        user,
        sessionId,
      });

      wsClient.connect().catch((error) => {
        console.error('Failed to connect WebSocket:', error);
      });

      return () => {
        wsClient.disconnect();
      };
    } else {
      resetWebSocketClient();
    }
  }, [isAuthenticated, sessionId, user, tenantId]);

  // On mount: verify the persisted session with the backend. Loading stays
  // true until validation resolves, so protected routes don't flash a login
  // redirect. Runs only on the client after hydration, so the server/client
  // first render stay identical (both see the empty initial state). All
  // setState calls live in async callbacks.
  useEffect(() => {
    let cancelled = false;

    const clearSession = () => {
      localStorage.removeItem('session_id');
      localStorage.removeItem('tenant_slug');
      localStorage.removeItem('user');
      setUser(null);
      setTenantSlug(null);
      setSessionId(null);
      setTenantId(null);
      setIsLoading(false);
    };

    authService
      .getCurrentSession()
      .then((session) => {
        if (cancelled) return;
        if (!session) {
          clearSession();
          return;
        }
        setUser(session.user);
        setTenantId(session.user.tenantId);
        setTenantSlug(authService.getCurrentTenantSlug());
        // Sin el id de sesión el WebSocket no conecta tras recargar la página
        // (avisos y presencia en vivo solo funcionaban justo después del login).
        setSessionId(localStorage.getItem('session_id'));
        setIsLoading(false);
      })
      .catch((error) => {
        if (cancelled) return;
        console.error('Error loading saved session:', error);
        clearSession();
      });

    return () => {
      cancelled = true;
    };
  }, []);

  const login = async (credentials: LoginCredentials) => {
    setIsLoading(true);
    try {
      const response = await authService.loginWithEmail(credentials);
      // Mismo saneado que auth.service: el slug acaba en headers HTTP, que
      // solo aceptan ISO-8859-1 (texto pegado puede traer acentos NFD).
      const safeTenantSlug = slugify(credentials.tenantSlug);
      setUser(response.user);
      setTenantId(response.user.tenantId);
      setTenantSlug(safeTenantSlug);

      // Persist to localStorage
      const sessionId = response.session.id;
      setSessionId(sessionId);
      localStorage.setItem('session_id', sessionId);
      localStorage.setItem('tenant_slug', safeTenantSlug);
      localStorage.setItem('user', JSON.stringify(response.user));
      if (response.user.tenantId) {
        localStorage.setItem('tenant_id', response.user.tenantId);
      }

      // Los avisos de otra cuenta que no cerró sesión dejan de llegar aquí.
      await stopForeignPushOnLogin();

      // WebSocket will auto-connect via useEffect
      return response.user;
    } catch (error) {
      throw error;
    } finally {
      setIsLoading(false);
    }
  };

  const loginSuperadmin = async (email: string, password: string) => {
    setIsLoading(true);
    try {
      const response = await authService.loginSuperadmin(email, password);
      setUser(response.user);
      setTenantId(null);
      setTenantSlug(null);

      const sessionId = response.session.id;
      setSessionId(sessionId);
      localStorage.setItem('session_id', sessionId);
      localStorage.setItem('user', JSON.stringify(response.user));

      // Esta cuenta no tiene restaurante ni avisos: los de este navegador son de otra.
      await unsubscribeThisBrowser().catch(() => undefined);
    } catch (error) {
      throw error;
    } finally {
      setIsLoading(false);
    }
  };

  const logout = async () => {
    setIsLoading(true);
    try {
      await stopPushOnLogout();
      await authService.logout();
      setUser(null);
      setTenantId(null);
      setTenantSlug(null);
      setSessionId(null);
      // Clear all session data
      localStorage.removeItem('session_id');
      localStorage.removeItem('tenant_slug');
      localStorage.removeItem('user');
      localStorage.removeItem('tenant_id');

      // Disconnect WebSocket
      resetWebSocketClient();
    } catch (error) {
      console.error('Error during logout:', error);
      // Force logout even if API call fails
      setUser(null);
      setTenantId(null);
      setTenantSlug(null);
      setSessionId(null);
      localStorage.removeItem('session_id');
      localStorage.removeItem('tenant_slug');
      localStorage.removeItem('user');
      localStorage.removeItem('tenant_id');

      // Disconnect WebSocket
      resetWebSocketClient();
    } finally {
      setIsLoading(false);
    }
  };

  const refreshSession = async () => {
    try {
      const session = await authService.refreshToken();
      if (session) {
        setUser(session.user);
        setTenantId(session.user.tenantId);
        setTenantSlug(authService.getCurrentTenantSlug());
      } else {
        // Session refresh failed
        setUser(null);
        setTenantId(null);
        setTenantSlug(null);
      }
    } catch (error) {
      console.error('Error refreshing session:', error);
      setUser(null);
      setTenantId(null);
      setTenantSlug(null);
    }
  };

  const refreshUser = async () => {
    const session = await authService.getCurrentSession();
    if (session) {
      setUser(session.user);
      localStorage.setItem('user', JSON.stringify(session.user));
    }
  };

  // Without memoizing, this object gets a new reference on every render of
  // AuthProvider (e.g. from unrelated children re-rendering), which makes
  // every consumer's `useEffect(..., [auth, ...])` (see use-websocket.ts)
  // tear down and recreate on each render — churning the WebSocket
  // connection and cascading re-renders through the tree.
  const value: AuthContextType = useMemo(
    () => ({
      user,
      tenantId,
      tenantSlug,
      sessionId,
      isLoading,
      isAuthenticated,
      login,
      loginSuperadmin,
      logout,
      refreshSession,
      refreshUser,
    }),
    [user, tenantId, tenantSlug, sessionId, isLoading, isAuthenticated],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (context === undefined) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
}