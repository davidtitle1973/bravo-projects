import { Link } from 'react-router-dom';
import type { Project } from '../lib/types';
import { addDays, shortDate, todayISO } from '../lib/format';
import { daysBetween, nextLine, nextMilestone, PHASE_LABEL, segments } from '../lib/phases';

const WEEKS = 8;
const MD = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric' });
const md = (iso: string) => MD.format(new Date(iso + 'T12:00:00'));

/** First Monday on or after the given day. */
function mondayFrom(iso: string): string {
  const day = new Date(iso + 'T12:00:00').getDay();
  return addDays(iso, (8 - day) % 7);
}

/**
 * Every running job as one row across the next eight weeks: phase-colored bars,
 * a red line for today, and the next milestone spelled out on the left.
 */
export function Runway({ projects, limit = 12 }: { projects: Project[]; limit?: number }) {
  const today = todayISO();
  const start = addDays(today, -3);
  const end = addDays(start, WEEKS * 7);
  const span = WEEKS * 7;
  const x = (iso: string) => Math.min(100, Math.max(0, (daysBetween(start, iso) / span) * 100));

  const rows = projects
    .filter((p) => p.status !== 'complete' && p.status !== 'on_hold')
    .map((p) => ({ p, next: nextMilestone(p, today) }))
    .sort((a, b) => (a.next?.date ?? '9999').localeCompare(b.next?.date ?? '9999') || a.p.name.localeCompare(b.p.name))
    .slice(0, limit);

  const weeks = Array.from({ length: WEEKS }, (_, i) => addDays(mondayFrom(start), i * 7)).filter((w) => w < end);

  return (
    <div className="runway card">
      <div className="rw-scroll">
        <div className="rw-inner">
          <div className="rw-row rw-head">
            <div className="rw-name muted small">Job</div>
            <div className="rw-track">
              {weeks.map((w) => (
                <span key={w} className="rw-week" style={{ left: `${x(w)}%` }}>
                  {md(w)}
                </span>
              ))}
            </div>
          </div>
          {rows.length === 0 && <div className="rw-empty muted">No running jobs. New bookings show up here.</div>}
          {rows.map(({ p, next }) => {
            const line = nextLine(p, today);
            const segs = segments(p, start, end);
            return (
              <Link key={p.id} to={`/projects/${p.id}`} className="rw-row">
                <div className="rw-name">
                  <span className="rw-title">{p.name}</span>
                  <span className={`rw-next ${line.soon ? 'soon' : ''}`}>{line.text}</span>
                </div>
                <div className="rw-track" aria-label={segs.map((s) => `${PHASE_LABEL[s.kind]} ${shortDate(s.from)} to ${shortDate(s.to)}`).join(', ')}>
                  {weeks.map((w) => (
                    <span key={w} className="rw-grid" style={{ left: `${x(w)}%` }} />
                  ))}
                  {segs.map((s, i) => (
                    <span
                      key={i}
                      className={`rw-bar status-${s.kind} ${s.tentative ? 'tentative' : ''}`}
                      style={{ left: `${x(s.from)}%`, width: `${Math.max(0.6, x(s.to) - x(s.from))}%` }}
                      title={`${PHASE_LABEL[s.kind]}${s.tentative ? ' (dates not set)' : `: ${shortDate(s.from)} to ${shortDate(addDays(s.to, -1))}`}`}
                    />
                  ))}
                  {next?.key === 'show' && next.date < end && (
                    <span className="rw-flag" style={{ left: `${x(next.date)}%` }}>
                      Show
                    </span>
                  )}
                  <span className="rw-today" style={{ left: `${x(today)}%` }} />
                </div>
              </Link>
            );
          })}
        </div>
      </div>
      <div className="rw-legend muted small">
        <span><i className="status-in_production" />Production</span>
        <span><i className="status-install" />Install</span>
        <span><i className="status-live" />Live</span>
        <span><i className="status-wrap" />Wrap</span>
        <span className="rw-legend-note">Red line is today. Faded bars have no dates yet.</span>
      </div>
    </div>
  );
}
