import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { isSupabaseConfigured, supabase } from '../lib/supabaseClient';

const AuthContext = createContext(null);
const PROFILE_CACHE_KEY = 'kamarahouse:profile-cache';

function readCachedProfile() {
  if (typeof window === 'undefined') return null;

  try {
    const raw = window.localStorage.getItem(PROFILE_CACHE_KEY);
    if (!raw) return null;

    const parsed = JSON.parse(raw);
    if (!parsed?.userId || !parsed?.profile) return null;
    return parsed;
  } catch {
    return null;
  }
}

function writeCachedProfile(userId, profile) {
  if (typeof window === 'undefined') return;

  try {
    if (profile && userId) {
      window.localStorage.setItem(
        PROFILE_CACHE_KEY,
        JSON.stringify({ userId, profile, ts: Date.now() }),
      );
    } else {
      window.localStorage.removeItem(PROFILE_CACHE_KEY);
    }
  } catch {
    // localStorage can be unavailable in restricted browser contexts.
  }
}

export function AuthProvider({ children }) {
  const [cachedAtMount] = useState(readCachedProfile);
  const [session, setSession] = useState(null);
  const [profile, setProfile] = useState(() => cachedAtMount?.profile || null);
  const [profileLoading, setProfileLoading] = useState(false);
  const [loading, setLoading] = useState(true);
  const [authError, setAuthError] = useState('');
  const loadedUserIdRef = useRef(cachedAtMount?.userId || null);
  const inflightProfileRef = useRef(null);

  const loadProfile = useCallback(async (userId, { force = false } = {}) => {
    if (!supabase || !userId) {
      loadedUserIdRef.current = null;
      inflightProfileRef.current = null;
      writeCachedProfile(null, null);
      setProfile(null);
      setProfileLoading(false);
      return null;
    }

    if (!force && loadedUserIdRef.current === userId) {
      return null;
    }

    if (!force && inflightProfileRef.current?.userId === userId) {
      return inflightProfileRef.current.promise;
    }

    if (loadedUserIdRef.current !== userId) {
      setProfile(null);
    }

    setProfileLoading(true);
    setAuthError('');

    const fetchPromise = (async () => {
      try {
        const { data, error } = await supabase
          .from('profiles')
          .select('*')
          .eq('id', userId)
          .maybeSingle();

        if (error) throw error;
        if (!data) throw new Error('მომხმარებლის პროფილი ვერ მოიძებნა.');

        loadedUserIdRef.current = userId;
        setProfile(data);
        writeCachedProfile(userId, data);
        return data;
      } catch (error) {
        loadedUserIdRef.current = null;
        setAuthError(error?.message || 'მომხმარებლის პროფილი ვერ ჩაიტვირთა.');
        setProfile(null);
        writeCachedProfile(null, null);
        return null;
      } finally {
        if (inflightProfileRef.current?.promise === fetchPromise) {
          inflightProfileRef.current = null;
          setProfileLoading(false);
        }
      }
    })();

    inflightProfileRef.current = { userId, promise: fetchPromise };
    return fetchPromise;
  }, []);

  useEffect(() => {
    if (!isSupabaseConfigured) {
      setLoading(false);
      setAuthError('Supabase env არ არის შევსებული.');
      return undefined;
    }

    let alive = true;

    const hydrateInitialSession = async () => {
      try {
        const { data, error } = await supabase.auth.getSession();
        if (!alive) return;
        if (error) throw error;

        const currentSession = data?.session || null;
        setSession(currentSession);

        if (!currentSession?.user?.id) {
          loadedUserIdRef.current = null;
          writeCachedProfile(null, null);
          setProfile(null);
          setProfileLoading(false);
          setLoading(false);
          return;
        }

        if (cachedAtMount?.userId === currentSession.user.id && cachedAtMount.profile) {
          loadedUserIdRef.current = currentSession.user.id;
          setProfile(cachedAtMount.profile);
          setProfileLoading(false);
        } else {
          await loadProfile(currentSession.user.id);
        }

        if (alive) {
          setLoading(false);
        }
      } catch (error) {
        if (!alive) return;
        setAuthError(error?.message || 'ავტორიზაციის შემოწმება ვერ დასრულდა.');
        setProfileLoading(false);
        setLoading(false);
      }
    };

    void hydrateInitialSession();

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((_event, nextSession) => {
      setSession(nextSession);

      if (nextSession?.user?.id) {
        if (loadedUserIdRef.current !== nextSession.user.id) {
          void loadProfile(nextSession.user.id);
        }
      } else {
        loadedUserIdRef.current = null;
        inflightProfileRef.current = null;
        writeCachedProfile(null, null);
        setProfile(null);
        setProfileLoading(false);
      }
    });

    return () => {
      alive = false;
      subscription.unsubscribe();
    };
  }, [cachedAtMount, loadProfile]);

  const signIn = useCallback(async (email, password) => {
    setAuthError('');

    const { error } = await supabase.auth.signInWithPassword({ email, password });

    if (error) {
      setAuthError(error.message);
      return { error };
    }

    return { error: null };
  }, []);

  const signOut = useCallback(async () => {
    await supabase.auth.signOut();
    loadedUserIdRef.current = null;
    inflightProfileRef.current = null;
    writeCachedProfile(null, null);
    setSession(null);
    setProfile(null);
    setProfileLoading(false);
  }, []);

  const value = useMemo(
    () => ({
      authError,
      isConfigured: isSupabaseConfigured,
      loading,
      profile,
      profileLoading,
      refreshProfile: () => loadProfile(session?.user?.id, { force: true }),
      session,
      signIn,
      signOut,
      user: session?.user || null,
    }),
    [authError, loadProfile, loading, profile, profileLoading, session, signIn, signOut],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const context = useContext(AuthContext);

  if (!context) {
    throw new Error('useAuth must be used inside AuthProvider');
  }

  return context;
}
