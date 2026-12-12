import { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { LIVE } from '../config.js';
import { api, getToken, setToken } from '../api.js';
import { SCHOOL } from '../data/mock.js';

const Ctx = createContext(null);
export const useAuth = () => useContext(Ctx);

const read = () => {
  try {
    if (LIVE && !getToken()) return null;
    return JSON.parse(sessionStorage.getItem('pd_user'));
  } catch { return null; }
};

const TITLES = { superadmin: 'Platform owner', admin: 'School Administrator', teacher: 'Teacher', parent: 'Parent' };
// DEMO-mode identities (live mode gets the real person from the server)
const DEMO = {
  admin: { name: 'Sana Rehman', role: 'admin' },
  teacher: { name: 'Ayesha Khan', role: 'teacher' },
  parent: { name: 'Tariq Malik', role: 'parent', parentId: 'p-malik' },
};

export function AuthProvider({ children }) {
  const [user, setUser] = useState(read);
  const [childId, setChildId] = useState(null); // null → first child of the logged-in parent

  const start = (u) => {
    const full = { ...u, title: TITLES[u.role], ...(u.role === 'parent' ? { parentId: u.parentId ?? u.id } : {}) };
    sessionStorage.setItem('pd_user', JSON.stringify(full));
    setChildId(null);
    setUser(full);
  };

  const logout = useCallback(() => { sessionStorage.removeItem('pd_user'); setToken(null); setUser(null); }, []);

  // LIVE:  login({ email, password }) → real JWT from the server.   DEMO: login('admin' | 'teacher' | 'parent')
  const login = async (arg) => {
    if (!LIVE) return start({ ...DEMO[arg], school: SCHOOL });
    const { token, user: u } = await api.post('/auth/login', { email: arg.email, password: arg.password });
    setToken(token);
    start(u);
  };

  // LIVE only: a brand-new school signs up and becomes its first admin.
  const registerSchool = async (payload) => {
    const { token, user: u } = await api.post('/auth/register-school', payload);
    setToken(token);
    start(u);
  };

  // If the server says the token is no longer valid, log out.
  useEffect(() => {
    window.addEventListener('pd-unauthorized', logout);
    return () => window.removeEventListener('pd-unauthorized', logout);
  }, [logout]);

  return <Ctx.Provider value={{ user, login, registerSchool, logout, childId, setChildId }}>{children}</Ctx.Provider>;
}
