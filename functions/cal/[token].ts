// Personal calendar feed: https://projects.bravomedia.com/cal/<token>.ics
// The secret token is the only credential; the database decides what it shows (calendar_feed()).
import { createClient } from '@supabase/supabase-js';
import { SUPABASE_KEY, SUPABASE_URL } from '../_lib/config';

type Feed = {
  name: string;
  projects: { id: string; name: string; status: string; venue: string | null; city: string | null; load_in: string | null; show_start: string | null; show_end: string | null; strike: string | null }[];
  tasks: { id: string; title: string; due: string; done: boolean; project_id: string; project: string }[];
};

const APP = 'https://projects.bravomedia.com';

function esc(s: string) {
  return s.replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');
}
function d(iso: string) {
  return iso.replace(/-/g, '');
}
function nextDay(iso: string) {
  const t = new Date(iso + 'T12:00:00Z');
  t.setUTCDate(t.getUTCDate() + 1);
  return t.toISOString().slice(0, 10).replace(/-/g, '');
}
/** Lines longer than 75 octets must be folded (RFC 5545). */
function fold(line: string) {
  const out: string[] = [];
  let s = line;
  while (s.length > 74) {
    out.push(s.slice(0, 74));
    s = ' ' + s.slice(74);
  }
  out.push(s);
  return out.join('\r\n');
}

function allDay(uid: string, start: string, endInclusive: string, summary: string, url: string, location?: string | null, stamp?: string) {
  return [
    'BEGIN:VEVENT',
    `UID:${uid}@projects.bravomedia.com`,
    `DTSTAMP:${stamp}`,
    `DTSTART;VALUE=DATE:${d(start)}`,
    `DTEND;VALUE=DATE:${nextDay(endInclusive)}`,
    `SUMMARY:${esc(summary)}`,
    location ? `LOCATION:${esc(location)}` : '',
    `URL:${url}`,
    `DESCRIPTION:${esc(url)}`,
    'TRANSP:TRANSPARENT',
    'END:VEVENT',
  ].filter(Boolean);
}

export const onRequestGet = async ({ params }: { params: { token: string } }) => {
  const token = String(params.token ?? '').replace(/\.ics$/, '');
  const db = createClient(SUPABASE_URL, SUPABASE_KEY, { auth: { persistSession: false } });
  const { data, error } = await db.rpc('calendar_feed', { p_token: token });
  if (error) return new Response('Calendar is unavailable right now', { status: 503 });
  if (!data) return new Response('Not found', { status: 404 });
  const f = data as Feed;
  const stamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d+Z$/, 'Z');

  const lines: string[] = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Bravo Media//Bravo Projects//EN', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH',
    `X-WR-CALNAME:Bravo Projects (${esc(f.name)})`, 'X-WR-TIMEZONE:America/New_York', 'REFRESH-INTERVAL;VALUE=DURATION:PT1H', 'X-PUBLISHED-TTL:PT1H'];

  for (const p of f.projects) {
    const url = `${APP}/projects/${p.id}`;
    const where = [p.venue, p.city].filter(Boolean).join(', ') || null;
    if (p.show_start) lines.push(...allDay(`show-${p.id}`, p.show_start, p.show_end && p.show_end >= p.show_start ? p.show_end : p.show_start, `${p.name}`, url, where, stamp));
    if (p.load_in) lines.push(...allDay(`loadin-${p.id}`, p.load_in, p.load_in, `Load-in: ${p.name}`, url, where, stamp));
    if (p.strike) lines.push(...allDay(`strike-${p.id}`, p.strike, p.strike, `Strike: ${p.name}`, url, where, stamp));
  }
  for (const t of f.tasks) {
    lines.push(...allDay(`task-${t.id}`, t.due, t.due, `${t.done ? '✓ ' : ''}${t.title} (${t.project})`, `${APP}/projects/${t.project_id}?task=${t.id}`, null, stamp));
  }
  lines.push('END:VCALENDAR');

  return new Response(lines.map(fold).join('\r\n') + '\r\n', {
    headers: {
      'Content-Type': 'text/calendar; charset=utf-8',
      'Cache-Control': 'private, max-age=300',
      'X-Robots-Tag': 'noindex',
    },
  });
};
