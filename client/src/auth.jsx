import { useQueryClient } from '@tanstack/react-query';
import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { api, refresh, setSignedOutHandler, setToken } from './api.js';

const AuthContext = createContext(null);
export const useAuth = () => useContext(AuthContext);

export function AuthProvider({ children }) {
  const client = useQueryClient();
  const [state, setState] = useState({ ready: false, user: null, error: null });

  const signedOut = useCallback(() => {
    setToken(null);
    client.clear();
    setState({ ready: true, user: null, error: null });
  }, [client]);

  const start = useCallback(({ accessToken, user }) => {
    setToken(accessToken);
    setState({ ready: true, user, error: null });
  }, []);

  const restore = useCallback(() => {
    refresh().then(start, (err) => {
      if (err.status !== 401) setState({ ready: false, user: null, error: err.message });
    });
  }, [start]);

  useEffect(() => {
    setSignedOutHandler(signedOut);
    restore();
  }, [signedOut, restore]);

  const value = useMemo(() => ({
    user: state.user,
    login: async (email, password) => {
      const session = await api('POST', '/auth/login', { email, password });
      client.clear();
      start(session);
    },
    logout: async () => {
      await api('POST', '/auth/logout');
      signedOut();
    },
    changePassword: async (currentPassword, newPassword) =>
      start(await api('POST', '/auth/change-password', { currentPassword, newPassword })),
  }), [state.user, client, start, signedOut]);

  if (state.error) {
    return (
      <div className="center-page">
        <p>{state.error}</p>
        <button className="btn primary" onClick={() => { setState({ ready: false, user: null, error: null }); restore(); }}>Try again</button>
      </div>
    );
  }
  if (!state.ready) return <div className="center-page" aria-busy="true"><span className="spinner" /></div>;
  return <AuthContext value={value}>{children}</AuthContext>;
}
