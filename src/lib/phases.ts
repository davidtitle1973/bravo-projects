import type { Project } from './types';
import { addDays, shortDate, todayISO } from './format';

/** Whole days from a to b (b - a), using local noon to dodge DST. */
export function daysBetween(a: string, b: string): number {
  return Math.round((new Date(b + 'T12:00:00').getTime() - new Date(a + 'T12:00:00').getTime()) / 86400000);
}

export type Milestone = { key: 'load_in' | 'show' | 'strike'; label: string; date: string };

/** The project's next milestone from today on (load-in, show, strike), if any. */
export function nextMilestone(p: Project, today = todayISO()): Milestone | null {
  const list: Milestone[] = [];
  if (p.load_in_date) list.push({ key: 'load_in', label: 'Load-in', date: p.load_in_date });
  if (p.show_start) list.push({ key: 'show', label: 'Show', date: p.show_start });
  if (p.strike_date) list.push({ key: 'strike', label: 'Strike', date: p.strike_date });
  return list.filter((m) => m.date >= today).sort((a, b) => a.date.localeCompare(b.date))[0] ?? null;
}

/** "Today", "Tomorrow", "in 16 days", "Jan 6". */
export function countdown(date: string, today = todayISO()): string {
  const d = daysBetween(today, date);
  if (d === 0) return 'today';
  if (d === 1) return 'tomorrow';
  if (d > 1 && d <= 60) return `in ${d} days`;
  return shortDate(date);
}

/** One plain line for where a job is next: "Load-in in 16 days" or "Show Jan 10 – 12". */
export function nextLine(p: Project, today = todayISO()): { text: string; soon: boolean } {
  const live = p.show_start && p.show_start <= today && (p.show_end ?? p.show_start) >= today;
  if (live) return { text: `Live through ${shortDate(p.show_end ?? p.show_start)}`, soon: false };
  const m = nextMilestone(p, today);
  if (!m) {
    const ended = p.show_end ?? p.show_start;
    if (ended && ended < today) return { text: `Show ended ${shortDate(ended)}`, soon: false };
    return { text: p.status === 'live' ? 'Running' : 'No dates yet', soon: false };
  }
  const d = daysBetween(today, m.date);
  return { text: `${m.label} ${countdown(m.date, today)}`, soon: d <= 7 };
}

export type Segment = { from: string; to: string; kind: 'booked' | 'in_production' | 'install' | 'live' | 'wrap'; tentative?: boolean };

/**
 * Splits a job into phase segments from its dates: prep until load-in,
 * install until the show, live through the show, wrap until strike.
 * A job with no load-in or show date gets one tentative bar in its current phase.
 */
export function segments(p: Project, windowStart: string, windowEnd: string): Segment[] {
  const prepKind = p.status === 'booked' ? 'booked' : 'in_production';
  const showStart = p.show_start;
  const showEnd = p.show_end ?? p.show_start;
  const loadIn = p.load_in_date ?? showStart;
  if (!loadIn || !showStart || !showEnd) {
    const kind = p.status === 'install' || p.status === 'live' || p.status === 'wrap' || p.status === 'booked' ? p.status : 'in_production';
    return [{ from: windowStart, to: windowEnd, kind, tentative: kind !== 'live' }];
  }
  const out: Segment[] = [];
  out.push({ from: p.start_date && p.start_date < loadIn ? p.start_date : windowStart, to: loadIn, kind: prepKind });
  if (loadIn < showStart) out.push({ from: loadIn, to: showStart, kind: 'install' });
  out.push({ from: showStart, to: addDays(showEnd, 1), kind: 'live' });
  out.push({ from: addDays(showEnd, 1), to: addDays(p.strike_date && p.strike_date > showEnd ? p.strike_date : showEnd, 2), kind: 'wrap' });
  return out.filter((s) => s.to > windowStart && s.from < windowEnd && s.to > s.from);
}

export const PHASE_LABEL: Record<Segment['kind'], string> = {
  booked: 'Booked',
  in_production: 'Production',
  install: 'Install',
  live: 'Live',
  wrap: 'Wrap',
};
