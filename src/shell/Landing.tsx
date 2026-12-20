// The public front door: tonight's alert, the way in, and what was delivered.
import { useState } from 'react';
import { signIn } from 'aws-amplify/auth';
import { DEMO_ACCOUNTS, DEMO_MODE, DEMO_PASSWORD } from '../demoAccounts';
import { ColdBanner } from '../modules/m3/ColdBanner';
import { ImpactLedger } from '../modules/m4/ImpactLedger';
import type { Role } from '../../shared/domain';
import { Clothesline, Disc, Icon, Logo } from './look';

const TILE: Record<Role, { look: string; tone: string; icon: 'route' | 'box' | 'house' | 'shield' }> = {
  VOLUNTEER: { look: 'mint', tone: 'var(--green)', icon: 'route' },
  SHELTER: { look: 'sky', tone: 'var(--blue)', icon: 'house' },
  COLLECTOR: { look: 'butter', tone: '#8a5a00', icon: 'box' },
  ADMIN: { look: 'peach', tone: '#b4432b', icon: 'shield' },
};

export function Landing({ onSignIn }: { onSignIn: (want?: 'report' | 'join') => void }) {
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
    <div className="front">
      <header>
        <div className="top">
          <span className="brand"><Logo />WinterNet</span>
          <button className="white push" style={{ marginLeft: 'auto' }} onClick={() => onSignIn()}>Sign in</button>
        </div>
        <Clothesline tall />
      </header>

      <main>
        <div className="hero">
          <div>
            <h1>Warm things.<br />Warm beds.<br />Tonight.</h1>
            <div className="row">
              <button className="big" onClick={() => onSignIn('report')}>Request help</button>
              <button className="big white" onClick={() => onSignIn('join')}>Sign up</button>
            </div>
          </div>
          <ColdBanner authMode="apiKey" />
        </div>

        {DEMO_MODE && (
          <section style={{ marginTop: 16 }}>
            <h2 style={{ paddingLeft: 6 }}>Try a demo</h2>
            <div className="roles-grid">
              {DEMO_ACCOUNTS.map((a) => {
                const t = TILE[a.role];
                return (
                  <button key={a.role} className={t.look} style={{ '--tone': t.tone }} disabled={!!busy} onClick={() => tryRole(a.email)}>
                    <Disc tone="white"><Icon name={t.icon} size={24} /></Disc>
                    {busy === a.email ? 'Opening…' : a.title}
                  </button>
                );
              })}
            </div>
            {error && <div className="note bad" role="alert" style={{ marginTop: 10 }}>Demo sign-in failed: {error}</div>}
          </section>
        )}
      </main>

      <footer className="page-width week">
        <ImpactLedger authMode="apiKey" />
        <span className="fill" />
        <span className="small muted">In danger? <a className="warn-text" href="tel:112">Call 112</a></span>
      </footer>
    </div>
  );
}
