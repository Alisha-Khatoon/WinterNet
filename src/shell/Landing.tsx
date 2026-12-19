// The public front door: tonight's alert, what was delivered, and the way in.
import { useState } from 'react';
import { signIn } from 'aws-amplify/auth';
import { DEMO_ACCOUNTS, DEMO_PASSWORD } from '../demoAccounts';
import { ColdBanner } from '../modules/m3/ColdBanner';
import { ImpactLedger } from '../modules/m4/ImpactLedger';

export function Landing({ onSignIn }: { onSignIn: (why?: string) => void }) {
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState('');

  async function tryRole(email: string) {
    setBusy(email);
    setError('');
    try {
      await signIn({ username: email, password: DEMO_PASSWORD });
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
    setBusy(null);
  }

  return (
    <div className="app landing">
      <header>
        <div className="brand">
          <span className="logo">🧣</span>
          <div>
            <h1>Blanket Run</h1>
            <div className="muted small">Warm things and warm beds, to the people who need them tonight</div>
          </div>
        </div>
        <button className="ghost" onClick={() => onSignIn()}>Sign in / Join</button>
      </header>

      <ColdBanner authMode="apiKey" />

      <div className="report-cta card">
        <div>
          <strong>Seen someone sleeping out in the cold?</strong>
          <div className="small muted">Report it and nearby volunteers and shelters with free beds are alerted. If they are in danger, call 112 first.</div>
        </div>
        <button onClick={() => onSignIn('Sign in to send a report. It keeps out fake alerts.')}>Report someone</button>
      </div>

      <div className="card">
        <h2>Try a role</h2>
        <p className="muted small">Open the app as any of the four roles with a shared demo login. Everything here is demo data.</p>
        <div className="role-grid">
          {DEMO_ACCOUNTS.map((a) => (
            <button key={a.role} className="role-card" disabled={!!busy} onClick={() => tryRole(a.email)}>
              <span className="role-icon">{a.icon}</span>
              <strong>{busy === a.email ? 'Opening…' : a.title}</strong>
              <span className="small">{a.blurb}</span>
            </button>
          ))}
        </div>
        {error && <div className="alert small">Demo login failed: {error}. Has someone run scripts/create-demo-users.mjs?</div>}
      </div>

      <ImpactLedger authMode="apiKey" />

      <div className="card how">
        <h2>How it works</h2>
        <ol>
          <li><b>Supply runs.</b> Donations at collection points go to the shelters that are coldest and have waited longest. Pickups and drop-offs are confirmed with 4-digit codes, so nothing goes missing.</li>
          <li><b>Beds and night rescue.</b> Shelters keep free beds up to date. Volunteers on night duty hold beds for people found sleeping out, with a hypothermia check.</li>
          <li><b>Cold-night command.</b> Every hour the app checks tonight's forecast at each shelter. On cold nights it sends a 6 pm alert in English and Hindi, with a voice version.</li>
          <li><b>WhatsApp intake and this ledger.</b> Shelters paste requests as they get them; everyone can see what was really delivered.</li>
        </ol>
        <p className="muted small">Not an emergency service. In an emergency call 112.</p>
      </div>
    </div>
  );
}
