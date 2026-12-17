import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { supabase } from '../lib/supabase';
import { useSession } from '../lib/session';
import { toast } from '../components/ui';

type Automation = { key: string; title: string; description: string; enabled: boolean; sort_order: number };

export function Automations() {
  const { me } = useSession();
  const [items, setItems] = useState<Automation[] | null>(null);
  const isAdmin = me?.role === 'admin';

  useEffect(() => {
    supabase
      .from('automations')
      .select('key,title,description,enabled,sort_order')
      .order('sort_order')
      .then(({ data }) => setItems((data as Automation[]) ?? []));
  }, []);

  async function flip(a: Automation, enabled: boolean) {
    setItems((cur) => cur?.map((x) => (x.key === a.key ? { ...x, enabled } : x)) ?? null);
    const { data, error } = await supabase.from('automations').update({ enabled, updated_by: me?.id, updated_at: new Date().toISOString() }).eq('key', a.key).select('key');
    if (error || !data?.length) {
      setItems((cur) => cur?.map((x) => (x.key === a.key ? { ...x, enabled: !enabled } : x)) ?? null);
      return toast("Couldn't change that");
    }
    toast(`${a.title}: ${enabled ? 'on' : 'off'}`);
  }

  return (
    <div className="page">
      <nav className="crumbs">
        <Link to="/overview">Overview</Link>
      </nav>
      <header className="page-header">
        <div>
          <h1>Automations</h1>
          <p className="subtitle">{isAdmin ? 'Rules that run by themselves. Switch any of them off.' : 'Rules that run by themselves. Admins can switch them on or off.'}</p>
        </div>
      </header>
      <div className="card list automations">
        {items?.map((a) => (
          <label key={a.key} className="setting automation">
            <span className="setting-main">
              <span className="automation-title">{a.title}</span>
              <span className="muted small">{a.description}</span>
            </span>
            <input type="checkbox" className="switch" role="switch" checked={a.enabled} disabled={!isAdmin} onChange={(e) => flip(a, e.target.checked)} />
          </label>
        ))}
      </div>
      <p className="muted small">Coming with the HubSpot connection: a deal marked won creates its project automatically.</p>
    </div>
  );
}
