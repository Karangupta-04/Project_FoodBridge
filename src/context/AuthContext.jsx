import { createContext, useContext, useEffect, useState, useCallback } from 'react';
import { supabase, isSupabaseConfigured } from '../lib/supabase';
import { dataService } from '../services/dataService';

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [profile, setProfile] = useState(null);
  const [loading, setLoading] = useState(true);

  const refreshProfile = useCallback(async () => {
    try {
      const current = await dataService.getCurrentProfile();
      setProfile(current);
      return current;
    } catch {
      setProfile(null);
      return null;
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    refreshProfile();

    if (isSupabaseConfigured && supabase) {
      const {
        data: { subscription },
      } = supabase.auth.onAuthStateChange((event) => {
        if (event === 'SIGNED_OUT') {
          setProfile(null);
          setLoading(false);
          return;
        }
        refreshProfile();
      });
      return () => subscription.unsubscribe();
    }
  }, [refreshProfile]);

  const signIn = async (credentials, captchaToken) => {
  const p = await dataService.signIn(credentials, captchaToken);
  setProfile(p);
  return p;
};

  const signInAsDemoPersona = async (personaId) => {
    const p = await dataService.signInAsDemoPersona(personaId);
    setProfile(p);
    return p;
  };

 const signUp = async (payload, captchaToken) => {
  const res = await dataService.signUp(payload, captchaToken);
  if (res.profile) setProfile(res.profile);
  return res;
};

  const signOut = async () => {
    await dataService.signOut();
    setProfile(null);
  };

  const resetDemo = async () => {
    dataService.resetDemoData();
    await refreshProfile();
  };

  const activateCapability = async (targetCapability) => {
    const updated = await dataService.activateCapability(profile, targetCapability);
    setProfile(updated);
    return updated;
  };

  return (
    <AuthContext.Provider
      value={{
        profile,
        loading,
        isLiveBackend: isSupabaseConfigured,
        signIn,
        signInAsDemoPersona,
        signUp,
        signOut,
        refreshProfile,
        resetDemo,
        activateCapability,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used inside AuthProvider');
  }
  return ctx;
}
