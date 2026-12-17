import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { supabase } from '../lib/supabase';
import { useSession } from '../lib/session';
import type { Notification } from '../lib/types';
import { relativeTime } from '../lib/format';
import { Avatar, Empty } from '../components/ui';

export function Inbox() {
  const { me, people } = useSession();
  const [items, setItems] = useState<Notification[] | null>(null);
  const navigate = useNavigate();

  useEffect(() => {
    if (!me) return;
    supabase
      .from('notifications')
      .select('*')
      .eq('user_id', me.id)
      .order('created_at', { ascending: false })
      .limit(100)
      .then(({ data }) => setItems((data as Notification[]) ?? []));
  }, [me]);

  const unread = (items ?? []).filter((n) => !n.read_at).length;

  async function markRead(ids: string[]) {
    if (!ids.length) return;
    const now = new Date().toISOString();
    setItems((cur) => cur?.map((n) => (ids.includes(n.id) ? { ...n, read_at: n.read_at ?? now } : n)) ?? null);
    await supabase.from('notifications').update({ read_at: now }).in('id', ids);
    window.dispatchEvent(new Event('inbox-changed'));
  }

  function open(n: Notification) {
    markRead([n.id]);
    if (n.project_id) navigate(`/projects/${n.project_id}${n.task_id ? `?task=${n.task_id}` : n.comment_id ? '?tab=updates' : ''}`);
  }

  return (
    <div className="page">
      <header className="page-header">
        <div>
          <h1>Inbox</h1>
          <p className="subtitle">{items === null ? '' : unread ? `${unread} new` : 'You\u2019re all caught up.'}</p>
        </div>
        {unread > 0 && (
          <button className="link-button" onClick={() => markRead(items!.filter((n) => !n.read_at).map((n) => n.id))}>
            Mark all as read
          </button>
        )}
      </header>
      {items !== null && items.length === 0 && <Empty title="Nothing here yet">When someone mentions you or assigns you a task, it shows up here.</Empty>}
      {items && items.length > 0 && (
        <div className="card list">
          {items.map((n) => {
            const actor = people.find((p) => p.id === n.actor_id);
            return (
              <button key={n.id} className={`inbox-row ${n.read_at ? '' : 'unread'}`} onClick={() => open(n)}>
                <span className="dot" aria-hidden />
                <Avatar person={actor} size={28} />
                <span className="inbox-main">
                  <span className="inbox-title">{n.title}</span>
                  {n.body && <span className="inbox-body">{n.body}</span>}
                </span>
                <span className="muted small">{relativeTime(n.created_at)}</span>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
