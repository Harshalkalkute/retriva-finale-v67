import React, { createContext, useContext, useEffect, useState, useMemo, useCallback } from 'react';
import type { User as SupabaseAuthUser, Session } from '@supabase/supabase-js';
import {
  supabase,
  isSupabaseReady,
  isMissingTableError,
  getStoredSupabaseConfig,
  inspectSupabaseDatabase,
} from '../lib/supabase.ts';
import type { User as AppUser } from '../types/index.ts';

export interface SchemaStatus {
  profilesMissing: boolean;
  reportsMissing: boolean;
  matchesMissing: boolean;
  claimsMissing: boolean;
  messagesMissing: boolean;
  notificationsMissing: boolean;
  storageBucketMissing: boolean;
  missingTables: string[];
  outdatedTables: string[];
  checked: boolean;
}

interface AuthContextType {
  user: SupabaseAuthUser | null;
  profile: AppUser | null;
  session: Session | null;
  loading: boolean;
  isConfigured: boolean;
  configSource: 'env' | 'storage' | 'none';
  schemaStatus: SchemaStatus;
  checkSchema: () => Promise<SchemaStatus>;
  signIn: (email: string, password: string) => Promise<{ error: Error | null }>;
  signUp: (email: string, password: string, fullName: string) => Promise<{ error: Error | null; requiresEmailConfirmation?: boolean }>;
  signOut: () => Promise<void>;
  resetPassword: (email: string) => Promise<{ error: Error | null }>;
  updateProfile: (updates: Partial<AppUser>) => Promise<{ error: Error | null }>;
  refreshProfile: () => Promise<void>;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<SupabaseAuthUser | null>(null);
  const [session, setSession] = useState<Session | null>(null);
  const [profile, setProfile] = useState<AppUser | null>(null);
  const [loading, setLoading] = useState(true);
  const [schemaStatus, setSchemaStatus] = useState<SchemaStatus>({
    profilesMissing: false,
    reportsMissing: false,
    matchesMissing: false,
    claimsMissing: false,
    messagesMissing: false,
    notificationsMissing: false,
    storageBucketMissing: false,
    missingTables: [],
    outdatedTables: [],
    checked: false,
  });

  const config = useMemo(() => getStoredSupabaseConfig(), []);

  // Check whether all 6 required Supabase tables and storage bucket exist with expected columns
  const checkSchema = useCallback(async (): Promise<SchemaStatus> => {
    if (!supabase) {
      const unconfiguredStatus: SchemaStatus = {
        profilesMissing: false,
        reportsMissing: false,
        matchesMissing: false,
        claimsMissing: false,
        messagesMissing: false,
        notificationsMissing: false,
        storageBucketMissing: false,
        missingTables: [],
        outdatedTables: [],
        checked: true,
      };
      return unconfiguredStatus;
    }

    const report = await inspectSupabaseDatabase();
    const nextStatus: SchemaStatus = {
      profilesMissing: !report.profilesTableExists,
      reportsMissing: !report.reportsTableExists,
      matchesMissing: !report.matchesTableExists,
      claimsMissing: !report.claimsTableExists,
      messagesMissing: !report.messagesTableExists,
      notificationsMissing: !report.notificationsTableExists,
      storageBucketMissing: !report.storageBucketExists,
      missingTables: report.missingTables,
      outdatedTables: report.outdatedTables || [],
      checked: true,
    };
    setSchemaStatus(nextStatus);
    return nextStatus;
  }, []);

  // Fetch or create profile row in public.profiles table
  const fetchProfile = useCallback(async (authUser: SupabaseAuthUser, customFullName?: string) => {
    if (!supabase) return;

    const resolvedName = customFullName || 
      authUser.user_metadata?.full_name || 
      authUser.user_metadata?.name || 
      authUser.email?.split('@')[0] || 
      'User';

    const fallbackProfile: AppUser = {
      id: authUser.id,
      name: resolvedName,
      email: authUser.email || '',
      avatar: authUser.user_metadata?.avatar_url || 'https://images.unsplash.com/photo-1534528741775-53994a69daeb?auto=format&fit=crop&w=250&q=80',
      phone: authUser.user_metadata?.phone || '',
      trustScore: 95,
      verified: true,
      createdAt: authUser.created_at,
    };

    try {
      const { data, error } = await supabase
        .from('profiles')
        .select('*')
        .eq('id', authUser.id)
        .single();

      if (error) {
        if (isMissingTableError(error)) {
          setSchemaStatus(prev => ({ ...prev, profilesMissing: true, checked: true }));
          setProfile(fallbackProfile);
          return;
        }

        // Row not found (PGRST116): automatically create it
        if (error.code === 'PGRST116') {
          const newProfileData = {
            id: authUser.id,
            name: resolvedName,
            email: authUser.email || '',
            avatar: fallbackProfile.avatar,
            phone: '',
            trust_score: 95,
            verified: true,
            created_at: new Date().toISOString(),
            updated_at: new Date().toISOString(),
          };

          const { data: inserted, error: insertError } = await supabase
            .from('profiles')
            .upsert(newProfileData)
            .select('*')
            .single();

          if (!insertError && inserted) {
            setProfile({
              id: inserted.id,
              name: inserted.name,
              email: inserted.email,
              avatar: inserted.avatar,
              phone: inserted.phone || '',
              trustScore: inserted.trust_score ?? 95,
              verified: Boolean(inserted.verified),
              createdAt: inserted.created_at || authUser.created_at,
            });
            return;
          }
        }
      }

      if (data) {
        setProfile({
          id: data.id,
          name: data.name || resolvedName,
          email: data.email || authUser.email || '',
          avatar: data.avatar || fallbackProfile.avatar,
          phone: data.phone || '',
          trustScore: data.trust_score ?? 95,
          verified: Boolean(data.verified),
          createdAt: data.created_at || authUser.created_at,
        });
      } else {
        setProfile(fallbackProfile);
      }
    } catch (err) {
      console.warn('Profile resolution note:', err);
      setProfile(fallbackProfile);
    }
  }, []);

  useEffect(() => {
    if (!supabase) {
      setLoading(false);
      return;
    }

    // 1. Initial schema check
    checkSchema();

    // 2. Get initial session
    supabase.auth.getSession().then(({ data: { session } }) => {
      setSession(session);
      setUser(session?.user ?? null);
      if (session?.user) {
        fetchProfile(session.user);
      }
      setLoading(false);
    }).catch(err => {
      console.error('Error fetching initial auth session:', err);
      setLoading(false);
    });

    // 3. Listen for auth changes (login, logout, token refresh)
    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, session) => {
      setSession(session);
      setUser(session?.user ?? null);
      if (session?.user) {
        fetchProfile(session.user);
      } else {
        setProfile(null);
      }
      setLoading(false);
    });

    return () => {
      subscription.unsubscribe();
    };
  }, [checkSchema, fetchProfile]);

  const signIn = async (email: string, password: string) => {
    if (!supabase) {
      return { error: new Error('Supabase is not configured. Please enter your Supabase URL and Anon Key in settings.') };
    }

    try {
      const { data, error } = await supabase.auth.signInWithPassword({
        email: email.trim(),
        password,
      });

      if (error) {
        return { error: new Error(error.message) };
      }

      if (data.user) {
        setUser(data.user);
        setSession(data.session);
        await fetchProfile(data.user);
      }

      return { error: null };
    } catch (err: any) {
      return { error: new Error(err.message || 'Login failed') };
    }
  };

  const signUp = async (email: string, password: string, fullName: string) => {
    if (!supabase) {
      return { error: new Error('Supabase is not configured. Please enter your Supabase URL and Anon Key in settings.') };
    }

    try {
      const { data, error } = await supabase.auth.signUp({
        email: email.trim(),
        password,
        options: {
          data: {
            full_name: fullName.trim(),
          },
        },
      });

      if (error) {
        return { error: new Error(error.message) };
      }

      // Check if email confirmation is required
      const requiresConfirmation = Boolean(data.user && !data.session);

       if (data.user && data.session) {
        setUser(data.user);
        if (data.session) setSession(data.session);
        // Automatically create and sync profile
        await fetchProfile(data.user, fullName.trim());
      }

      return { error: null, requiresEmailConfirmation: requiresConfirmation };
    } catch (err: any) {
      return { error: new Error(err.message || 'Registration failed') };
    }
  };

  const signOut = async () => {
    if (supabase) {
      try {
        await supabase.auth.signOut();
      } catch (err) {
        console.error('Error during signOut:', err);
      }
    }
    setUser(null);
    setSession(null);
    setProfile(null);
  };

  const resetPassword = async (email: string) => {
    if (!supabase) {
      return { error: new Error('Supabase is not configured.') };
    }

    try {
      const { error } = await supabase.auth.resetPasswordForEmail(email.trim(), {
        redirectTo: window.location.origin,
      });
      if (error) return { error: new Error(error.message) };
      return { error: null };
    } catch (err: any) {
      return { error: new Error(err.message || 'Password reset request failed') };
    }
  };

  const updateProfile = async (updates: Partial<AppUser>) => {
    if (!user || !supabase) {
      return { error: new Error('User not authenticated') };
    }

    try {
      const dbUpdates: any = {
        updated_at: new Date().toISOString(),
      };
      if (updates.name !== undefined) dbUpdates.name = updates.name;
      if (updates.phone !== undefined) dbUpdates.phone = updates.phone;
      if (updates.avatar !== undefined) dbUpdates.avatar = updates.avatar;

      const { error } = await supabase
        .from('profiles')
        .update(dbUpdates)
        .eq('id', user.id);

      if (error) {
        console.error('Profile table update error:', error.message);
        if (isMissingTableError(error)) {
          setSchemaStatus(prev => ({ ...prev, profilesMissing: true, checked: true }));
          return { error: new Error("Database error: Table 'public.profiles' does not exist in your Supabase project.") };
        }
        return { error: new Error(error.message) };
      }

      // Update state locally
      setProfile(prev => prev ? { ...prev, ...updates } : null);
      return { error: null };
    } catch (err: any) {
      return { error: new Error(err.message || 'Failed to update profile') };
    }
  };

  const refreshProfile = async () => {
    if (user) {
      await fetchProfile(user);
    }
    await checkSchema();
  };

  return (
    <AuthContext.Provider
      value={{
        user,
        profile,
        session,
        loading,
        isConfigured: isSupabaseReady,
        configSource: config.source,
        schemaStatus,
        checkSchema,
        signIn,
        signUp,
        signOut,
        resetPassword,
        updateProfile,
        refreshProfile,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};

export const useAuth = () => {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
};
