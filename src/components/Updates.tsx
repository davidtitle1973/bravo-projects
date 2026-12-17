import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { supabase } from '../lib/supabase';
import { useSession } from '../lib/session';
import type { Comment, Profile } from '../lib/types';
import { displayName, relativeTime } from '../lib/format';
import { mentionedIds, renderPieces } from '../lib/mentions';
import { Avatar, Empty, toast } from './ui';

/** The conversation on a project or a single task: newest first, with a composer on top. */
export function Updates({
  projectId,
  taskId,
  taskTitles,
  onCount,
}: {
  projectId: string;
  taskId?: string;
  taskTitles?: Record<string, string>;
  onCount?: (n: number) => void;
}) {
  const { people } = useSession();
  const [items, setItems] = useState<Comment[] | null>(null);

  useEffect(() => {
    let q = supabase.from('comments').select('*').eq('project_id', projectId).order('created_at', { ascending: false }).limit(300);
    if (taskId) q = q.eq('task_id', taskId);
    q.then(({ data }) => setItems((data as Comment[]) ?? []));

    const ch = supabase
      .channel(`comments-${projectId}-${taskId ?? 'all'}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'comments', filter: `project_id=eq.${projectId}` }, (e) => {
        const row = (e.new ?? e.old) as Comment;
        if (taskId && row.task_id !== taskId) return;
        setItems((cur) => {
          if (!cur) return cur;
          if (e.eventType === 'DELETE') return cur.filter((c) => c.id !== (e.old as Comment).id);
          const rest = cur.filter((c) => c.id !== row.id);
          return e.eventType === 'INSERT' ? [row, ...rest] : cur.map((c) => (c.id === row.id ? row : c));
        });
      })
      .subscribe();
    return () => {
      supabase.removeChannel(ch);
    };
  }, [projectId, taskId]);

  useEffect(() => {
    if (items) onCount?.(items.length);
  }, [items, onCount]);

  async function post(body: string, mentions: string[]) {
    const { data, error } = await supabase
      .from('comments')
      .insert({ project_id: projectId, task_id: taskId ?? null, body, mentions })
      .select('*')
      .single();
    if (error || !data) {
      toast("Couldn't post that update");
      return false;
    }
    setItems((cur) => [data as Comment, ...(cur ?? []).filter((c) => c.id !== (data as Comment).id)]);
    return true;
  }

  async function remove(c: Comment) {
    setItems((cur) => cur?.filter((x) => x.id !== c.id) ?? null);
    const { error } = await supabase.from('comments').delete().eq('id', c.id);
    if (error) {
      setItems((cur) => (cur ? [c, ...cur].sort((a, b) => b.created_at.localeCompare(a.created_at)) : cur));
      return toast("Couldn't delete that update");
    }
    toast('Update deleted', {
      label: 'Undo',
      run: async () => {
        const { id: _id, ...rest } = c;
        const { data } = await supabase.from('comments').insert({ ...rest, mentions: [] }).select('*').single();
        if (data) setItems((cur) => [...(cur ?? []), data as Comment].sort((a, b) => b.created_at.localeCompare(a.created_at)));
      },
    });
  }

  return (
    <section className="updates">
      <Composer people={people} onPost={post} placeholder={taskId ? 'Write an update on this task. Type @ to mention someone.' : 'Write an update. Type @ to mention someone.'} />
      {items !== null && items.length === 0 && !taskId && <Empty title="No updates yet">Post progress, decisions and questions here so the whole team sees them.</Empty>}
      <div className="update-list">
        {items?.map((c) => (
          <UpdateItem key={c.id} c={c} people={people} taskTitle={!taskId && c.task_id ? taskTitles?.[c.task_id] : undefined} onDelete={() => remove(c)} />
        ))}
      </div>
    </section>
  );
}

function UpdateItem({ c, people, taskTitle, onDelete }: { c: Comment; people: Profile[]; taskTitle?: string; onDelete: () => void }) {
  const { me } = useSession();
  const author = people.find((p) => p.id === c.author_id);
  const pieces = useMemo(() => renderPieces(c.body, c.mentions ?? [], people), [c.body, c.mentions, people]);
  const mine = me && (me.id === c.author_id || me.role === 'admin');
  const isClaude = c.body.startsWith('Claude cross-check');
  return (
    <article className="update card">
      <header>
        {isClaude ? (
          <span className="avatar avatar-initials avatar-claude" style={{ width: 28, height: 28, fontSize: 13 }} aria-hidden>
            ✳
          </span>
        ) : (
          <Avatar person={author} size={28} />
        )}
        <div className="update-who">
          <strong>{isClaude ? 'Claude' : displayName(author)}</strong>
          <span className="muted small">
            {relativeTime(c.created_at)}
            {taskTitle && <> · on <span className="update-task">{taskTitle}</span></>}
          </span>
        </div>
        {mine && (
          <button className="link-button quiet" onClick={onDelete} aria-label="Delete update">
            Delete
          </button>
        )}
      </header>
      <p className="update-body">
        {pieces.map((p, i) =>
          p.kind === 'mention' ? (
            <span key={i} className="mention">{p.text}</span>
          ) : p.kind === 'link' ? (
            <a key={i} href={p.text} target="_blank" rel="noreferrer">{p.text.replace(/^https?:\/\//, '').slice(0, 60)}</a>
          ) : (
            <span key={i}>{p.text}</span>
          ),
        )}
      </p>
    </article>
  );
}

/** Text box with @mention suggestions. ⌘↵ posts. */
export function Composer({ people, onPost, placeholder }: { people: Profile[]; onPost: (body: string, mentions: string[]) => Promise<boolean>; placeholder: string }) {
  const [text, setText] = useState('');
  const [picked, setPicked] = useState<string[]>([]);
  const [query, setQuery] = useState<{ start: number; q: string } | null>(null);
  const [active, setActive] = useState(0);
  const [busy, setBusy] = useState(false);
  const ref = useRef<HTMLTextAreaElement>(null);

  const matches = useMemo(() => {
    if (!query) return [];
    const q = query.q.toLowerCase();
    return people.filter((p) => p.active && (displayName(p).toLowerCase().includes(q) || p.email.toLowerCase().startsWith(q))).slice(0, 6);
  }, [query, people]);

  function onChange(v: string) {
    setText(v);
    const caret = ref.current?.selectionStart ?? v.length;
    const before = v.slice(0, caret);
    const m = /(^|\s)@([\p{L}.'-]*(?: [\p{L}.'-]*)?)$/u.exec(before);
    if (m) {
      setQuery({ start: caret - m[2].length - 1, q: m[2] });
      setActive(0);
    } else setQuery(null);
  }

  function choose(p: Profile) {
    if (!query) return;
    const caret = ref.current?.selectionStart ?? text.length;
    const tag = '@' + displayName(p) + ' ';
    const next = text.slice(0, query.start) + tag + text.slice(caret);
    setText(next);
    setPicked((ids) => [...ids, p.id]);
    setQuery(null);
    requestAnimationFrame(() => {
      const pos = query.start + tag.length;
      ref.current?.focus();
      ref.current?.setSelectionRange(pos, pos);
    });
  }

  async function submit() {
    const body = text.trim();
    if (!body || busy) return;
    setBusy(true);
    const ok = await onPost(body, mentionedIds(body, picked, people));
    setBusy(false);
    if (ok) {
      setText('');
      setPicked([]);
    }
  }

  function onKey(e: KeyboardEvent<HTMLTextAreaElement>) {
    if (query && matches.length) {
      if (e.key === 'ArrowDown') return e.preventDefault(), setActive((a) => (a + 1) % matches.length);
      if (e.key === 'ArrowUp') return e.preventDefault(), setActive((a) => (a - 1 + matches.length) % matches.length);
      if (e.key === 'Enter' || e.key === 'Tab') return e.preventDefault(), choose(matches[active]);
      if (e.key === 'Escape') return setQuery(null);
    }
    if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
      e.preventDefault();
      submit();
    }
  }

  return (
    <div className={`composer card ${text ? 'is-active' : ''}`}>
      <textarea ref={ref} rows={text ? 3 : 1} value={text} placeholder={placeholder} onChange={(e) => onChange(e.target.value)} onKeyDown={onKey} />
      {query && matches.length > 0 && (
        <ul className="mention-menu" role="listbox">
          {matches.map((p, i) => (
            <li key={p.id} role="option" aria-selected={i === active} className={i === active ? 'active' : ''} onMouseDown={(e) => (e.preventDefault(), choose(p))} onMouseEnter={() => setActive(i)}>
              <Avatar person={p} size={20} />
              <span>{displayName(p)}</span>
            </li>
          ))}
        </ul>
      )}
      {text && (
        <div className="composer-actions">
          <span className="muted small">⌘↵ to post</span>
          <button className="button primary" disabled={busy || !text.trim()} onClick={submit}>
            Post
          </button>
        </div>
      )}
    </div>
  );
}
