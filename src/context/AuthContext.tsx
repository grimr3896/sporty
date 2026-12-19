import React, { createContext, useContext, useState, useEffect, useCallback } from 'react';
import { api, setMemoryToken, ApiError } from '@/src/lib/api';
import type { AuthUser, HealthStatus, SetupStatus } from '@/shared/types/index.ts';

interface AuthContextValue {
  user: AuthUser | null;
  loading: boolean;
  health: HealthStatus | null;
  setup: SetupStatus | null;
  refreshSystem: () => Promise<void>;
  login: (identifier: string, password: string) => Promise<AuthUser>;
  claimAdmin: (payload: {
    fullName: string;
    email: string;
    username: string;
    password: string;
    confirmPassword: string;
  }) => Promise<AuthUser>;
  logout: () => Promise<void>;
  hasPermission: (perm: string) => boolean;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [health, setHealth] = useState<HealthStatus | null>(null);
  const [setup, setSetup] = useState<SetupStatus | null>(null);
  const [loading, setLoading] = useState(true);

  const fetchHealth = useCallback(async (): Promise<HealthStatus> => {
    const res = await fetch('/api/health', { credentials: 'include' });
    const json = await res.json();
    return json.data as HealthStatus;
  }, []);

  const refreshSystem = useCallback(async () => {
    setLoading(true);
    try {
      const h = await fetchHealth();
      setHealth(h);

      const s = await api.get<SetupStatus>('/api/auth/setup-status');
      setSetup(s);

      if (s.hasSuperAdmin) {
        try {
          const me = await api.get<{ user: AuthUser }>('/api/auth/me');
          setUser(me.user);
        } catch (err) {
          if (err instanceof ApiError && (err.status === 401 || err.status === 503)) {
            setUser(null);
          }
        }
      } else {
        setUser(null);
      }
    } catch {
      setHealth({
        status: 'degraded',
        api: 'ok',
        database: 'disconnected',
        databaseLatencyMs: null,
        migrationsApplied: null,
        hasUsers: null,
        projectRef: 'wjrrcvljhkciuzgmdxck',
        timestamp: new Date().toISOString(),
        message: 'Could not reach the Express API server.',
      });
    } finally {
      setLoading(false);
    }
  }, [fetchHealth]);

  useEffect(() => {
    void refreshSystem();
  }, [refreshSystem]);

  const login = useCallback(async (identifier: string, password: string) => {
    const data = await api.post<{ user: AuthUser; token: string }>('/api/auth/login', {
      identifier,
      password,
    });
    setMemoryToken(data.token);
    setUser(data.user);
    return data.user;
  }, []);

  const claimAdmin = useCallback(async (payload: {
    fullName: string;
    email: string;
    username: string;
    password: string;
    confirmPassword: string;
  }) => {
    const data = await api.post<{ user: AuthUser; token: string }>('/api/auth/claim-admin', payload);
    setMemoryToken(data.token);
    setUser(data.user);
    setSetup((prev) => (prev ? { ...prev, hasSuperAdmin: true, setupRequired: false } : prev));
    return data.user;
  }, []);

  const logout = useCallback(async () => {
    try {
      await api.post('/api/auth/logout');
    } catch {
      // ignore logout transport error
    }
    setMemoryToken(null);
    setUser(null);
  }, []);

  const hasPermission = useCallback(
    (perm: string) => {
      if (!user) return false;
      if (user.role === 'SUPER_ADMIN') return true;
      return user.permissions.includes(perm);
    },
    [user],
  );

  return (
    <AuthContext.Provider
      value={{
        user,
        loading,
        health,
        setup,
        refreshSystem,
        login,
        claimAdmin,
        logout,
        hasPermission,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
