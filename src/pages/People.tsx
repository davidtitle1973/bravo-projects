import { useEffect, useState } from 'react';
import { supabase } from '../lib/supabase';
import { useSession } from '../lib/session';
import type { Role } from '../lib/types';
import { ROLE_LABEL } from '../lib/types';
import { displayName } from '../lib/format';
import { Avatar, toast } from '../components/ui';

const ROLES: Role[] = ['admin', 'finance', 'producer', 'member', 'freelancer'];
const ROLE_HELP: Record<Role, string> = {
  admin: 'Everything, including money, people and settings',
  finance: 'All projects and all money',
  producer: 'All projects; money and editing on projects they produce or are on',
  member: 'Projects they are on, without money; their own tasks',
  freelancer: 'Only tasks assigned to them',
};

export function People() {
  const { people, me, refreshPeople } = useSession();
  const [invites, setInvites] = useState<{ email: string; role: Role }[]>([]);
  const [email, setEmail] = useState('');
  const [role, setRole] = useState<Role>('freelancer');

  const loadInvites = () =>
    supabase.from('invites').select('email,role').order('email').then(({ data }) => setInvites((data as { email: string; role: Role }[]) ?? []));
  useEffect(() => {
    loadInvites();
  }, []);

  async function setPersonRole(id: string, r: Role) {
    const { error } = await supabase.from('profiles').update({ role: r }).eq('id', id);
    if (error) return toast("Couldn't change the role");
    await refreshPeople();
    toast('Role updated');
  }
  async function setActive(id: string, active: boolean) {
    await supabase.from('profiles').update({ active }).eq('id', id);
    await refreshPeople();
  }
  async function invite(e: React.FormEvent) {
    e.preventDefault();
    const v = email.trim().toLowerCase();
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(v)) return toast('Enter a valid email');
    const { error } = await supabase.from('invites').upsert({ email: v, role });
    if (error) return toast("Couldn't save the invite");
    setEmail('');
    loadInvites();
    toast('Invite saved. They can now sign in with Google.');
  }

  const joined = new Set(people.map((p) => p.email));

  return (
    <div className="page">
      <header className="page-header">
        <div>
          <h1>People</h1>
          <p className="subtitle">Anyone with a Bravo Google account can sign in as a team member. Freelancers need an invite.</p>
        </div>
      </header>

      <div className="card list">
        {people.map((p) => (
          <div key={p.id} className={`person-row ${p.active ? '' : 'inactive'}`}>
            <Avatar person={p} size={32} />
            <div className="person-main">
              <span>{displayName(p)}</span>
              <span className="muted small">{p.email}</span>
            </div>
            <select className="select" value={p.role} disabled={p.id === me?.id} onChange={(e) => setPersonRole(p.id, e.target.value as Role)} title={ROLE_HELP[p.role]}>
              {ROLES.map((r) => (
                <option key={r} value={r}>
                  {ROLE_LABEL[r]}
                </option>
              ))}
            </select>
            {p.id !== me?.id && (
              <button className="link-button" onClick={() => setActive(p.id, !p.active)}>
                {p.active ? 'Turn off access' : 'Restore access'}
              </button>
            )}
          </div>
        ))}
      </div>

      <h3 className="section-title">Invite someone</h3>
      <form className="card invite" onSubmit={invite}>
        <input value={email} onChange={(e) => setEmail(e.target.value)} placeholder="name@example.com" />
        <select className="select" value={role} onChange={(e) => setRole(e.target.value as Role)}>
          {ROLES.map((r) => (
            <option key={r} value={r}>
              {ROLE_LABEL[r]}
            </option>
          ))}
        </select>
        <button className="button primary">Invite</button>
      </form>
      <p className="muted small">{ROLE_HELP[role]}.</p>

      {invites.filter((i) => !joined.has(i.email)).length > 0 && (
        <>
          <h3 className="section-title">Invited, not signed in yet</h3>
          <div className="card list">
            {invites
              .filter((i) => !joined.has(i.email))
              .map((i) => (
                <div key={i.email} className="person-row">
                  <span className="person-main">{i.email}</span>
                  <span className="muted">{ROLE_LABEL[i.role]}</span>
                </div>
              ))}
          </div>
        </>
      )}

      <h3 className="section-title">What each role can do</h3>
      <div className="card list">
        {ROLES.map((r) => (
          <div key={r} className="person-row">
            <strong className="role-name">{ROLE_LABEL[r]}</strong>
            <span className="muted">{ROLE_HELP[r]}</span>
          </div>
        ))}
      </div>
    </div>
  );
}
