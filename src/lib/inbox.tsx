import { useEffect, useState } from 'react';
import { supabase } from './supabase';
import { useSession } from './session';

/** Live count of unread inbox items for the signed-in person. */
export function useUnread(): number {
  const { me } = useSession();
  const [n, setN] = useState(0);
  useEffect(() => {
    if (!me) return;
    const load = () =>
      supabase
        .from('notifications')
        .select('id', { count: 'exact', head: true })
        .eq('user_id', me.id)
        .is('read_at', null)
        .then(({ count }) => setN(count ?? 0));
    load();
    const ch = supabase
      .channel(`inbox-${me.id}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'notifications', filter: `user_id=eq.${me.id}` }, load)
      .subscribe();
    window.addEventListener('inbox-changed', load);
    return () => {
      supabase.removeChannel(ch);
      window.removeEventListener('inbox-changed', load);
    };
  }, [me]);
  return n;
}
