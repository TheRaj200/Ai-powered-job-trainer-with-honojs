import { queryClient } from '../../lib/query-client';
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import type { SessionResponse } from '@interview-trainer/contracts';
import { getSession } from './auth.api';
import { ApiError } from '../../lib/api';

type AuthState = {
  session: SessionResponse | null;
  loading: boolean;
  checking: boolean;
  error: string;
  refresh: () => Promise<void>;
};
async function checkSession() {
  try {
    return await getSession();
  } catch (error) {
    // Retry only transient read failures, never authentication denials or writes.
    if (
      !(error instanceof ApiError) ||
      ![0, 502, 503, 504].includes(error.status) ||
      !navigator.onLine
    )
      throw error;
    await new Promise((resolve) => setTimeout(resolve, 700));
    return getSession();
  }
}
const AuthContext = createContext<AuthState | null>(null);
export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<SessionResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [checking, setChecking] = useState(false);
  const [error, setError] = useState('');
  const requestVersion = useRef(0);
  const identity = useRef<string | null>(null);
  const inFlight = useRef<Promise<SessionResponse> | null>(null);
  const refresh = useCallback(async () => {
    const version = ++requestVersion.current;
    setChecking(true);
    try {
      const request = inFlight.current ?? checkSession();
      inFlight.current = request;
      const value = await request;
      if (inFlight.current === request) inFlight.current = null;
      if (version !== requestVersion.current) return;
      if (identity.current !== value.user.id) queryClient.clear();
      identity.current = value.user.id;
      setSession(value);
      setError('');
    } catch (cause) {
      if (version !== requestVersion.current) return;
      inFlight.current = null;
      if (cause instanceof ApiError && cause.status === 401) {
        queryClient.clear();
        identity.current = null;
        setSession(null);
      }
      setError(
        cause instanceof ApiError && cause.status === 401
          ? ''
          : !navigator.onLine
            ? 'You’re offline. Reconnect to continue.'
            : cause instanceof ApiError && (cause.status === 0 || cause.status >= 500)
              ? 'We can’t reach the server right now. Please try again shortly.'
              : 'We couldn’t check your sign-in status. Please try again.',
      );
    } finally {
      if (version === requestVersion.current) {
        setLoading(false);
        setChecking(false);
      }
    }
  }, []);
  useEffect(() => {
    void refresh();
    const expired = () => {
      requestVersion.current++;
      inFlight.current = null;
      identity.current = null;
      queryClient.clear();
      setSession(null);
      setError('');
      setLoading(false);
      setChecking(false);
    };
    const visible = () => {
      if (document.visibilityState === 'visible') void refresh();
    };
    window.addEventListener('session-expired', expired);
    window.addEventListener('focus', visible);
    window.addEventListener('online', visible);
    document.addEventListener('visibilitychange', visible);
    return () => {
      window.removeEventListener('session-expired', expired);
      window.removeEventListener('focus', visible);
      window.removeEventListener('online', visible);
      document.removeEventListener('visibilitychange', visible);
    };
  }, [refresh]);
  useEffect(() => {
    if (!session) return;
    const expiresAt = Date.parse(session.expiresAt);
    const timeout = setTimeout(
      () => {
        if (Date.now() >= expiresAt) {
          requestVersion.current++;
          inFlight.current = null;
          identity.current = null;
          queryClient.clear();
          setSession(null);
          setError('');
          setChecking(false);
          setLoading(false);
        } else void refresh();
      },
      Math.min(2_147_483_647, Math.max(0, expiresAt - Date.now())),
    );
    return () => clearTimeout(timeout);
  }, [session, refresh]);
  return (
    <AuthContext.Provider value={{ session, loading, checking, error, refresh }}>
      {children}
    </AuthContext.Provider>
  );
}
export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) throw new Error('AuthProvider is required');
  return context;
}
