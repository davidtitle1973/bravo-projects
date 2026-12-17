import { useEffect, useState } from 'react';
import { supabase } from '../lib/supabase';
import { useSession } from '../lib/session';

type Details = { authorization_id: string; client: { name: string; uri?: string }; scope: string };

// Shown when Claude (or another approved app) asks to connect to Bravo Projects.
// Supabase sends the person here with ?authorization_id=...; they approve or deny.
export function OAuthConsent() {
  const { me } = useSession();
  const id = new URLSearchParams(window.location.search).get('authorization_id') ?? '';
  const [details, setDetails] = useState<Details | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!id) { setError('This link is missing its request. Start the connection again from Claude.'); return; }
    supabase.auth.oauth.getAuthorizationDetails(id).then(({ data, error }) => {
      if (error || !data) { setError(error?.message ?? 'This request has expired. Start again from Claude.'); return; }
      if (!('authorization_id' in data)) { window.location.href = data.redirect_url; return; } // already approved
      setDetails(data as Details);
    });
  }, [id]);

  const decide = async (approve: boolean) => {
    setBusy(true);
    const fn = approve ? supabase.auth.oauth.approveAuthorization : supabase.auth.oauth.denyAuthorization;
    const { data, error } = await fn.call(supabase.auth.oauth, id, { skipBrowserRedirect: true });
    if (error || !data) { setBusy(false); setError(error?.message ?? 'Something went wrong. Try again.'); return; }
    window.location.href = data.redirect_url;
  };

  return (
    <div className="login">
      <div className="login-card consent">
        <img src="/bravo-logo.png" alt="Bravo" width={56} height={56} />
        {error ? (
          <>
            <h1>Can't connect</h1>
            <p>{error}</p>
          </>
        ) : !details ? (
          <p>Checking the request…</p>
        ) : (
          <>
            <h1>Connect {details.client.name}?</h1>
            <p>
              {details.client.name} will be able to read and update Bravo Projects as{' '}
              <strong>{me?.full_name ?? me?.email}</strong>. It sees only what you can see here, and changes are logged under your name.
            </p>
            <div className="consent-actions">
              <button className="button" onClick={() => decide(false)} disabled={busy}>Don't allow</button>
              <button className="button primary" onClick={() => decide(true)} disabled={busy}>Allow</button>
            </div>
            <p className="muted small">You can disconnect any time in Claude's connector settings.</p>
          </>
        )}
      </div>
    </div>
  );
}
