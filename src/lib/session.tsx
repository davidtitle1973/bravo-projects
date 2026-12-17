import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import type { Session } from '@supabase/supabase-js';
import { supabase } from './supabase';
import type { Profile, Role } from './types';

interface Ctx {
  session: Session | null;
  me: Profile | null;
  people: Profile[];
  loading: boolean;
  refreshPeople: () => Promise<void>;
  can: (what: 'createProject' | 'managePeople' | 'seeAllProjects') => boolean;
}

const SessionContext = createContext<Ctx | null>(null);

export function SessionProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [people, setPeople] = useState<Profile[]>([]);
  const [loading, setLoading] = useState(true);

  async function refreshPeople() {
    const { data } = await supabase.from('profiles').select('*').order('full_name');
    setPeople((data as Profile[]) ?? []);
  }

  useEffect(() => {
    supabase.auth.getSession().then(async ({ data }) => {
      setSession(data.session);
      if (data.session) await refreshPeople();
      setLoading(false);
    });
    const { data: sub } = supabase.auth.onAuthStateChange((_e, s) => {
      setSession(s);
      if (s) refreshPeople();
    });
    return () => sub.subscription.unsubscribe();
  }, []);

  const me = people.find((p) => p.id === session?.user.id) ?? null;
  const role: Role | undefined = me?.role;

  const can: Ctx['can'] = (what) => {
    if (!role) return false;
    if (what === 'createProject') return role === 'admin' || role === 'producer';
    if (what === 'managePeople') return role === 'admin';
    return role === 'admin' || role === 'finance' || role === 'producer';
  };

  return (
    <SessionContext.Provider value={{ session, me, people, loading, refreshPeople, can }}>
      {children}
    </SessionContext.Provider>
  );
}

export function useSession() {
  const c = useContext(SessionContext);
  if (!c) throw new Error('SessionProvider missing');
  return c;
}
