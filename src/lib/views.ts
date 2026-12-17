import { addDays, todayISO } from './format';
import type { Project } from './types';

export type ProjectFilters = {
  q?: string;
  producer?: string | 'me' | '';
  client?: string;
  when?: '' | 'next30' | 'next90' | 'thisMonth' | 'past';
  showDone?: boolean;
  layout?: 'list' | 'board';
};

export const WHEN_LABEL: Record<NonNullable<ProjectFilters['when']>, string> = {
  '': 'Any time',
  next30: 'Next 30 days',
  next90: 'Next 90 days',
  thisMonth: 'This month',
  past: 'Already happened',
};

export function applyFilters(list: Project[], f: ProjectFilters, meId?: string): Project[] {
  const today = todayISO();
  const q = (f.q ?? '').trim().toLowerCase();
  return list.filter((p) => {
    if (!f.showDone && p.status === 'complete') return false;
    if (q && !`${p.name} ${p.clients?.name ?? ''} ${p.venue ?? ''} ${p.city ?? ''} ${p.agency_partner ?? ''}`.toLowerCase().includes(q)) return false;
    if (f.producer === 'me' && p.producer_id !== meId) return false;
    if (f.producer && f.producer !== 'me' && p.producer_id !== f.producer) return false;
    if (f.client && p.client_id !== f.client) return false;
    const start = p.show_start ?? p.load_in_date ?? p.start_date;
    const end = p.show_end ?? p.strike_date ?? start;
    if (f.when) {
      if (!start) return false;
      if (f.when === 'past') return (end ?? start) < today;
      if (f.when === 'thisMonth') return start.slice(0, 7) <= today.slice(0, 7) && (end ?? start).slice(0, 7) >= today.slice(0, 7);
      const horizon = addDays(today, f.when === 'next30' ? 30 : 90);
      return (end ?? start) >= today && start <= horizon;
    }
    return true;
  });
}

export function isDefault(f: ProjectFilters) {
  return !f.q && !f.producer && !f.client && !f.when && !f.showDone;
}
