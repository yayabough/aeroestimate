'use client';

import {
  createContext,
  useContext,
  useEffect,
  useState,
  ReactNode,
} from 'react';

type User = {
  id: string;
  email: string;
};

type AuthContextType = {
  user: User | null;
  loading: boolean;
  credits: number;
  loginWithEmail: (email: string) => Promise<void>;
  logout: () => Promise<void>;
  addCredits: (amount: number) => void;
  consumeCredit: (amount?: number) => boolean;
};

const AuthContext = createContext<AuthContextType | undefined>(undefined);

const STORAGE_KEY = 'aeroestimate_auth';

type StoredPayload = {
  user: User | null;
  credits: number;
};

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [credits, setCredits] = useState<number>(0);
  const [loading, setLoading] = useState(true);

  // Charge l'état depuis localStorage au premier render client
  useEffect(() => {
    try {
      const raw = typeof window !== 'undefined'
        ? window.localStorage.getItem(STORAGE_KEY)
        : null;

      if (raw) {
        const parsed: StoredPayload = JSON.parse(raw);
        if (parsed?.user) {
          setUser(parsed.user);
          setCredits(parsed.credits ?? 0);
        }
      }
    } catch (err) {
      console.error('Failed to load auth state', err);
    } finally {
      setLoading(false);
    }
  }, []);

  // Sauvegarde dans localStorage
  function persist(nextUser: User | null, nextCredits: number) {
    try {
      const payload: StoredPayload = {
        user: nextUser,
        credits: nextCredits,
      };
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
    } catch (err) {
      console.error('Failed to persist auth state', err);
    }
  }

  async function loginWithEmail(email: string) {
    // TODO : ici tu pourras brancher ton vrai backend / Supabase / NextAuth.
    // Pour l’instant on génère juste un user local.
    const newUser: User = {
      id: `local-${Date.now()}`,
      email,
    };
    setUser(newUser);
    persist(newUser, credits);
  }

  async function logout() {
    setUser(null);
    setCredits(0);
    try {
      window.localStorage.removeItem(STORAGE_KEY);
    } catch {
      // ignore
    }
  }

  function addCredits(amount: number) {
    setCredits((prev) => {
      const next = prev + amount;
      persist(user, next);
      return next;
    });
  }

  function consumeCredit(amount = 1): boolean {
    if (credits < amount) return false;
    setCredits((prev) => {
      const next = prev - amount;
      persist(user, next);
      return next;
    });
    return true;
  }

  const value: AuthContextType = {
    user,
    loading,
    credits,
    loginWithEmail,
    logout,
    addCredits,
    consumeCredit,
  };

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used inside <AuthProvider>');
  }
  return ctx;
}
