import { createContext, use, useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';

import {
  api,
  ApiError,
  clearSession,
  getServer,
  hasSession,
  lastSetCookie,
  loadCredentials,
  setServer,
} from './api';
import type { Me } from './types';

type AuthState = {
  status: 'loading' | 'signedOut' | 'signedIn';
  me: Me | null;
  server: string;
  /** `beforeEnter` runs after the server accepted the login, before the app switches to signed in. */
  signIn: (server: string, email: string, password: string, beforeEnter?: () => Promise<void>) => Promise<void>;
  signInWithCode: (server: string, code: string, beforeEnter?: () => Promise<void>) => Promise<void>;
  signOut: () => Promise<void>;
  refreshMe: () => Promise<void>;
  expired: () => void;
};

const AuthContext = createContext<AuthState | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [status, setStatus] = useState<AuthState['status']>('loading');
  const [me, setMe] = useState<Me | null>(null);
  const [server, setServerState] = useState(getServer());

  useEffect(() => {
    (async () => {
      const creds = await loadCredentials().catch(() => ({ server: getServer(), hasCookie: false }));
      setServerState(creds.server);
      if (!creds.hasCookie) {
        setStatus('signedOut');
        return;
      }
      try {
        setMe(await api<Me>('/me'));
        setStatus('signedIn');
      } catch {
        setStatus('signedOut');
      }
    })();
  }, []);

  // Shared tail of both sign in ways: the server answered with a session cookie, check it works.
  const enter = useCallback(async (beforeEnter?: () => Promise<void>) => {
    if (!hasSession())
      throw new Error(
        lastSetCookie
          ? `Anmeldung ok, aber das Cookie ist unbekannt: ${lastSetCookie.slice(0, 80)}`
          : 'Anmeldung ok, aber iOS gibt das Sitzungs-Cookie nicht an die App weiter.',
      );
    try {
      setMe(await api<Me>('/me'));
    } catch (e) {
      if (e instanceof ApiError && e.status === 401)
        throw new Error('Anmeldung ok, aber der Server erkennt die Sitzung nicht (Cookie wird nicht mitgeschickt).');
      throw e;
    }
    await beforeEnter?.();
    setStatus('signedIn');
  }, []);

  const signIn = useCallback(
    async (url: string, email: string, password: string, beforeEnter?: () => Promise<void>) => {
      await setServer(url);
      setServerState(getServer());
      await api('/auth/sign-in/email', { body: { email: email.trim(), password, rememberMe: true } });
      await enter(beforeEnter);
    },
    [enter],
  );

  /** Passkey (or any web) login: the web page hands over a one-time code, exchanged for a session. */
  const signInWithCode = useCallback(
    async (url: string, code: string, beforeEnter?: () => Promise<void>) => {
      await setServer(url);
      setServerState(getServer());
      await api('/auth/app-login/exchange', { body: { code } });
      await enter(beforeEnter);
    },
    [enter],
  );

  const signOut = useCallback(async () => {
    try {
      await api('/auth/sign-out', { body: {} });
    } catch {}
    await clearSession();
    setMe(null);
    setStatus('signedOut');
  }, []);

  const refreshMe = useCallback(async () => {
    try {
      setMe(await api<Me>('/me'));
    } catch {}
  }, []);

  const expired = useCallback(() => {
    clearSession();
    setMe(null);
    setStatus('signedOut');
  }, []);

  const value = useMemo(
    () => ({ status, me, server, signIn, signInWithCode, signOut, refreshMe, expired }),
    [status, me, server, signIn, signInWithCode, signOut, refreshMe, expired],
  );
  return <AuthContext value={value}>{children}</AuthContext>;
}

export function useAuth() {
  const ctx = use(AuthContext);
  if (!ctx) throw new Error('AuthProvider fehlt');
  return ctx;
}
