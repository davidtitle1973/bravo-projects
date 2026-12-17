import { supabase, configured } from '../lib/supabase';

export function Login() {
  const signIn = () =>
    supabase.auth.signInWithOAuth({
      provider: 'google',
      options: { redirectTo: window.location.href, // keeps e.g. /oauth/consent?authorization_id=… after sign-in
      queryParams: { hd: 'bravomedia.com', prompt: 'select_account' } },
    });

  return (
    <div className="login">
      <div className="login-card">
        <img src="/bravo-logo.png" alt="Bravo" width={56} height={56} />
        <h1>Bravo Projects</h1>
        <p>Every booked job, its tasks and its team, in one place.</p>
        <button className="button primary large" onClick={signIn} disabled={!configured}>
          Continue with Google
        </button>
        {!configured && <p className="muted small">Setup needed: add the Supabase keys (see docs/SETUP.md).</p>}
        <p className="muted small">Use your Bravo Google account. Freelancers need an invite.</p>
      </div>
    </div>
  );
}
