import { Fragment, useEffect, useRef, useState, type ReactNode } from 'react';

/*
  The project overview: plain text with light formatting.
    Label: value        → a row with the label in the left column
    Label:              → a label whose value is the bullets under it
    - item              → a bullet
    [text](https://…)   → a link; bare https:// links work too
    (unconfirmed)       → shown in a muted tag
*/

type Block =
  | { kind: 'row'; label: string; value: string; items: string[] }
  | { kind: 'para'; text: string; items: string[] };

function parse(src: string): Block[] {
  const blocks: Block[] = [];
  for (const raw of src.split('\n')) {
    const line = raw.trimEnd();
    if (!line.trim()) continue;
    const bullet = line.match(/^\s*[-•*]\s+(.*)$/);
    if (bullet) {
      const last = blocks[blocks.length - 1];
      if (last) last.items.push(bullet[1]);
      else blocks.push({ kind: 'para', text: '', items: [bullet[1]] });
      continue;
    }
    const row = line.match(/^([A-Z][^:]{0,28}):\s*(.*)$/);
    if (row && !/https?$/i.test(row[1])) blocks.push({ kind: 'row', label: row[1], value: row[2], items: [] });
    else blocks.push({ kind: 'para', text: line, items: [] });
  }
  return blocks;
}

const TOKEN = /\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)|(https?:\/\/[^\s)]+)|\((unconfirmed[^)]*)\)/gi;

function inline(text: string): ReactNode[] {
  const out: ReactNode[] = [];
  let at = 0;
  for (const m of text.matchAll(TOKEN)) {
    if (m.index! > at) out.push(text.slice(at, m.index));
    if (m[1]) out.push(<a key={m.index} href={m[2]} target="_blank" rel="noreferrer">{m[1]}</a>);
    else if (m[3]) out.push(<a key={m.index} href={m[3]} target="_blank" rel="noreferrer">{shortUrl(m[3])}</a>);
    else out.push(<span key={m.index} className="ov-unconfirmed">{m[4]}</span>);
    at = m.index! + m[0].length;
  }
  if (at < text.length) out.push(text.slice(at));
  return out;
}

function shortUrl(u: string) {
  try {
    const url = new URL(u);
    if (url.hostname.includes('google.com')) return url.hostname.startsWith('docs') ? 'Google Doc' : 'Google Drive';
    if (url.hostname.includes('hubspot')) return 'HubSpot';
    return url.hostname.replace(/^www\./, '');
  } catch {
    return u;
  }
}

function Items({ items }: { items: string[] }) {
  if (!items.length) return null;
  return (
    <ul className="ov-items">
      {items.map((it, i) => <li key={i}>{inline(it)}</li>)}
    </ul>
  );
}

export function ProjectOverview({ value, onSave, disabled, full }: { value: string | null; onSave: (v: string) => void; disabled?: boolean; full?: boolean }) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(value ?? '');
  const [open, setOpen] = useState(!!full);
  const [tall, setTall] = useState(false);
  const body = useRef<HTMLDivElement>(null);
  const area = useRef<HTMLTextAreaElement>(null);

  useEffect(() => setDraft(value ?? ''), [value]);
  useEffect(() => {
    if (body.current) setTall(body.current.scrollHeight > 340);
  }, [value, editing]);
  useEffect(() => {
    if (editing && area.current) {
      area.current.focus();
      area.current.style.height = 'auto';
      area.current.style.height = `${area.current.scrollHeight + 2}px`;
    }
  }, [editing]);

  if (!value && disabled) return null;

  const done = () => {
    setEditing(false);
    if (draft.trim() !== (value ?? '')) onSave(draft.trim());
  };

  return (
    <section className="overview card">
      <header className="ov-head">
        <h2>Overview</h2>
        {!disabled && !editing && (
          <button className="link-button" onClick={() => setEditing(true)}>{value ? 'Edit' : 'Add'}</button>
        )}
        {editing && (
          <span className="ov-actions">
            <button className="link-button" onClick={() => (setDraft(value ?? ''), setEditing(false))}>Cancel</button>
            <button className="link-button strong" onClick={done}>Done</button>
          </span>
        )}
      </header>

      {editing ? (
        <>
          <textarea
            ref={area}
            className="ov-edit"
            value={draft}
            onChange={(e) => {
              setDraft(e.target.value);
              e.target.style.height = 'auto';
              e.target.style.height = `${e.target.scrollHeight + 2}px`;
            }}
            onKeyDown={(e) => {
              if (e.key === 'Escape') (setDraft(value ?? ''), setEditing(false));
              if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) done();
            }}
            placeholder={'Client: \nAgency: \nWhat we make: \nWhere: \nKey dates: \nScope:\n- \nContacts:\n- \nDocs:\n- '}
          />
          <p className="ov-tip">Use "Label: value" lines and "- " bullets. Links work. No money here.</p>
        </>
      ) : value ? (
        <>
          <div ref={body} className={`ov-body ${tall && !open ? 'clamped' : ''}`}>
            {parse(value).map((b, i) =>
              b.kind === 'row' ? (
                <div className="ov-row" key={i}>
                  <span className="ov-label">{b.label}</span>
                  <div className="ov-value">
                    {b.value && <span>{inline(b.value)}</span>}
                    <Items items={b.items} />
                  </div>
                </div>
              ) : (
                <Fragment key={i}>
                  {b.text && <p className="ov-para">{inline(b.text)}</p>}
                  <Items items={b.items} />
                </Fragment>
              ),
            )}
          </div>
          {tall && !full && <button className="link-button ov-more" onClick={() => setOpen(!open)}>{open ? 'Show less' : 'Show all'}</button>}
        </>
      ) : (
        <button className="ov-empty" onClick={() => setEditing(true)}>Add the client, what we're making, where, key dates, contacts and main docs</button>
      )}
    </section>
  );
}
