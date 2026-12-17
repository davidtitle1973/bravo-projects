import { useEffect, useRef, useState, type DragEvent } from 'react';
import { supabase } from '../lib/supabase';
import { useSession } from '../lib/session';
import type { Attachment } from '../lib/types';
import { displayName, relativeTime } from '../lib/format';
import { toast } from './ui';

const BUCKET = 'attachments';
const MAX = 50 * 1024 * 1024;

function size(n: number | null) {
  if (!n) return '';
  if (n < 1024 * 1024) return `${Math.max(1, Math.round(n / 1024))} KB`;
  return `${(n / 1024 / 1024).toFixed(1)} MB`;
}

function kind(name: string, mime: string | null) {
  const ext = name.split('.').pop()?.toLowerCase() ?? '';
  if (mime?.startsWith('image/')) return 'IMG';
  if (mime?.startsWith('video/')) return 'VID';
  if (ext === 'pdf') return 'PDF';
  return (ext || 'FILE').slice(0, 4).toUpperCase();
}

/** Files on a project (taskId omitted) or one task. Drop files anywhere on the box, or tap Add files. */
export function Attachments({ projectId, taskId, showTask, taskTitles }: { projectId: string; taskId?: string; showTask?: boolean; taskTitles?: Record<string, string> }) {
  const { me, people } = useSession();
  const [items, setItems] = useState<Attachment[] | null>(null);
  const [uploading, setUploading] = useState(0);
  const [over, setOver] = useState(false);
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => {
    let q = supabase.from('attachments').select('*').eq('project_id', projectId).order('created_at', { ascending: false });
    if (taskId) q = q.eq('task_id', taskId);
    q.then(({ data }) => setItems((data as Attachment[]) ?? []));
  }, [projectId, taskId]);

  async function upload(files: FileList | File[]) {
    for (const f of Array.from(files)) {
      if (f.size > MAX) {
        toast(`${f.name} is over 50 MB. Put it in the Drive folder instead.`);
        continue;
      }
      setUploading((n) => n + 1);
      const safe = f.name.replace(/[^\w.\- ]+/g, '_');
      const path = `${projectId}/${taskId ?? 'project'}/${crypto.randomUUID()}-${safe}`;
      const up = await supabase.storage.from(BUCKET).upload(path, f, { contentType: f.type || undefined });
      if (up.error) {
        toast(`Couldn't upload ${f.name}`);
      } else {
        const { data, error } = await supabase
          .from('attachments')
          .insert({ project_id: projectId, task_id: taskId ?? null, path, name: f.name, size_bytes: f.size, mime_type: f.type || null })
          .select('*')
          .single();
        if (error || !data) {
          await supabase.storage.from(BUCKET).remove([path]);
          toast(`Couldn't save ${f.name}`);
        } else setItems((cur) => [data as Attachment, ...(cur ?? [])]);
      }
      setUploading((n) => n - 1);
    }
  }

  async function open(a: Attachment) {
    const { data } = await supabase.storage.from(BUCKET).createSignedUrl(a.path, 60, { download: !a.mime_type?.match(/^(image|video)\/|pdf/) ? a.name : undefined });
    if (data?.signedUrl) window.open(data.signedUrl, '_blank', 'noopener');
    else toast("Couldn't open that file");
  }

  async function remove(a: Attachment) {
    setItems((cur) => cur?.filter((x) => x.id !== a.id) ?? null);
    const { error } = await supabase.from('attachments').delete().eq('id', a.id);
    if (error) {
      setItems((cur) => [a, ...(cur ?? [])]);
      return toast("Couldn't remove that file");
    }
    // The database row is gone; the stored file goes too unless Undo is pressed within 5 seconds.
    const timer = window.setTimeout(() => supabase.storage.from(BUCKET).remove([a.path]), 5200);
    toast(`Removed ${a.name}`, {
      label: 'Undo',
      run: async () => {
        window.clearTimeout(timer);
        const { id: _i, created_at: _c, ...rest } = a;
        const { data } = await supabase.from('attachments').insert(rest).select('*').single();
        if (data) setItems((cur) => [data as Attachment, ...(cur ?? [])]);
      },
    });
  }

  const onDrop = (e: DragEvent) => {
    e.preventDefault();
    setOver(false);
    if (e.dataTransfer.files.length) upload(e.dataTransfer.files);
  };

  return (
    <div
      className={`files ${over ? 'is-over' : ''}`}
      onDragOver={(e) => (e.preventDefault(), setOver(true))}
      onDragLeave={() => setOver(false)}
      onDrop={onDrop}
    >
      <div className="files-head">
        <span className="muted small">{uploading ? `Uploading ${uploading}…` : 'Drop files here, up to 50 MB each'}</span>
        <button className="link-button" onClick={() => input.current?.click()}>
          Add files
        </button>
        <input ref={input} type="file" multiple hidden onChange={(e) => e.target.files && (upload(e.target.files), (e.target.value = ''))} />
      </div>
      {items?.length ? (
        <ul className="file-list">
          {items.map((a) => {
            const who = people.find((p) => p.id === a.uploaded_by);
            const canRemove = me && (me.id === a.uploaded_by || me.role === 'admin' || me.role === 'producer');
            return (
              <li key={a.id}>
                <button className="file" onClick={() => open(a)}>
                  <span className="file-kind">{kind(a.name, a.mime_type)}</span>
                  <span className="file-main">
                    <span className="file-name">{a.name}</span>
                    <span className="muted small">
                      {[size(a.size_bytes), displayName(who), relativeTime(a.created_at), showTask && a.task_id ? taskTitles?.[a.task_id] : null].filter(Boolean).join(' · ')}
                    </span>
                  </span>
                </button>
                {canRemove && (
                  <button className="link-button quiet" onClick={() => remove(a)} aria-label={`Remove ${a.name}`}>
                    Remove
                  </button>
                )}
              </li>
            );
          })}
        </ul>
      ) : null}
    </div>
  );
}
