// The signed-in app: one set of at most three tabs per role, the shared map,
// and the live activity feed. Each tab is a screen from one module.
import { useEffect, useState } from 'react';
import type { ReactNode } from 'react';
import { fetchAuthSession, getCurrentUser, signOut } from 'aws-amplify/auth';
import type { Role } from '../../shared/domain';
import { useSnapshot } from './data';
import type { Change, ViewProps } from './data';
import { MapView } from './MapView';
import { TonightTab } from '../modules/m1/TonightTab';
import { MyRunsTab } from '../modules/m1/MyRunsTab';
import { StockTab } from '../modules/m1/StockTab';
import { HandoversTab } from '../modules/m1/HandoversTab';
import { QualityTab } from '../modules/m1/QualityTab';
import { ShelterNeedsCard } from '../modules/m1/NeedsEditor';
import { IncomingRunsCard } from '../modules/m1/IncomingTab';
import { AdminOverview, VerifyShelters } from '../modules/m1/AdminOverview';
import { RescueTab } from '../modules/m2/RescueTab';
import { BedsTab } from '../modules/m2/BedsTab';
import { ReportForm } from '../modules/m2/ReportForm';
import { AdminReports } from '../modules/m2/AdminReports';
import { ColdBanner } from '../modules/m3/ColdBanner';
import { AlertsAdmin } from '../modules/m3/AlertsAdmin';
import { WhatsAppIntake } from '../modules/m4/WhatsAppIntake';
import { ImpactLedger } from '../modules/m4/ImpactLedger';
import { DemoTab } from './DemoTab';

type Tab = { id: string; label: string; render: (p: ViewProps) => ReactNode };

const TABS: Record<Role, Tab[]> = {
  VOLUNTEER: [
    { id: 'tonight', label: 'Tonight', render: (p) => <TonightTab {...p} /> },
    { id: 'runs', label: 'My runs', render: (p) => <MyRunsTab {...p} /> },
    { id: 'rescue', label: 'Rescue', render: (p) => <RescueTab {...p} /> },
  ],
  COLLECTOR: [
    { id: 'stock', label: 'Stock', render: (p) => <StockTab {...p} /> },
    { id: 'handovers', label: 'Handovers', render: (p) => <HandoversTab {...p} /> },
    { id: 'quality', label: 'Quality', render: (p) => <QualityTab {...p} /> },
  ],
  SHELTER: [
    { id: 'needs', label: 'Needs', render: (p) => <><WhatsAppIntake {...p} /><ShelterNeedsCard {...p} /></> },
    { id: 'beds', label: 'Beds', render: (p) => <BedsTab {...p} /> },
    { id: 'incoming', label: 'Incoming', render: (p) => <IncomingRunsCard {...p} /> },
  ],
  ADMIN: [
    { id: 'overview', label: 'Overview', render: (p) => <><AdminOverview {...p} /><ImpactLedger authMode="userPool" refreshKey={p.snap.pickups} /></> },
    { id: 'verify', label: 'Verify', render: (p) => <><VerifyShelters {...p} /><AdminReports {...p} /></> },
    { id: 'alerts', label: 'Alerts', render: (p) => <AlertsAdmin {...p} /> },
    { id: 'demo', label: 'Demo', render: (p) => <DemoTab {...p} /> },
  ],
};

const ROLE_LABEL: Record<Role, string> = { VOLUNTEER: 'Volunteer', COLLECTOR: 'Collection point', SHELTER: 'Shelter', ADMIN: 'Coordinator' };

export function RoleApp() {
  // Ask Auth directly, not useAuthenticator(): its `user` is still undefined right
  // after sign-in, and its `signOut` can be ignored after a "Try a role" login.
  const [me, setMe] = useState<{ userId: string; loginId: string } | null>(null);
  const [roles, setRoles] = useState<Role[] | null>(null);
  const [role, setRole] = useState<Role | null>(null);
  const [tab, setTab] = useState<string>('');
  const [reporting, setReporting] = useState(false);
  const [toast, setToast] = useState<Change | null>(null);
  const [pickFn, setPickFn] = useState<((lat: number, lng: number) => void) | null>(null);
  const [picked, setPicked] = useState<{ lat: number; lng: number } | null>(null);
  const canSeeReports = !!roles?.some((r) => r !== 'COLLECTOR');
  const { snap, loading, feed } = useSnapshot(canSeeReports);

  useEffect(() => {
    void Promise.all([getCurrentUser(), fetchAuthSession()]).then(([user, s]) => {
      setMe({ userId: user.userId, loginId: user.signInDetails?.loginId ?? '' });
      const groups = (s.tokens?.accessToken.payload['cognito:groups'] as string[] | undefined) ?? [];
      // A coordinator can look at every role's screens (handy for the demo).
      const r: Role[] = groups.includes('ADMIN') ? ['ADMIN', 'VOLUNTEER', 'COLLECTOR', 'SHELTER'] : (groups.filter((g) => g in TABS) as Role[]);
      setRoles(r);
      if (r[0]) {
        setRole(r[0]);
        setTab(TABS[r[0]][0].id);
      }
    });
  }, []);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 6000);
    return () => clearTimeout(t);
  }, [toast]);

  const pickOnMap = (fn: ((lat: number, lng: number) => void) | null) => {
    setPicked(null);
    setPickFn(() => fn);
  };
  const choose = (r: Role, t = TABS[r][0].id) => {
    setRole(r);
    setTab(t);
    pickOnMap(null);
    setReporting(false);
  };
  const props: ViewProps = { userId: me?.userId ?? '', roles: roles ?? [], snap, notify: setToast, pickOnMap, picked };
  const current = role ? TABS[role].find((t) => t.id === tab) ?? TABS[role][0] : null;
  // Map clicks go to the report form, or to whichever screen asked.
  const onPick = reporting || pickFn ? (lat: number, lng: number) => { setPicked({ lat, lng }); pickFn?.(lat, lng); } : undefined;

  return (
    <div className="app">
      <header>
        <div className="brand">
          <span className="logo">🧣</span>
          <div>
            <h1>Blanket Run</h1>
            <div className="muted small">{role ? ROLE_LABEL[role] : ''} · {me?.loginId}</div>
          </div>
        </div>
        <div className="who">
          <button className="report-btn" onClick={() => { pickOnMap(null); setReporting(true); }}>Report someone sleeping out</button>
          <button className="ghost" onClick={() => void signOut()}>Sign out</button>
        </div>
      </header>

      {roles && roles.length === 0 && (
        <div className="card warn">Your account has no role yet. If you just signed up, sign out and back in. Otherwise ask a coordinator to add you.</div>
      )}

      {roles && roles.length > 1 && (
        <nav className="roles">
          <span className="muted small">View as</span>
          {roles.map((r) => (
            <button key={r} className={r === role ? 'active' : ''} onClick={() => choose(r)}>{ROLE_LABEL[r]}</button>
          ))}
        </nav>
      )}

      {role && (
        <nav className="tabs">
          {TABS[role].map((t) => (
            <button key={t.id} className={t.id === current?.id ? 'active' : ''} onClick={() => choose(role, t.id)}>{t.label}</button>
          ))}
        </nav>
      )}

      {role && role !== 'ADMIN' && <ColdBanner compact authMode="userPool" alerts={snap.alerts} />}

      <main>
        <section className="left">
          {reporting && <ReportForm {...props} onLocate={setPicked} onDone={() => { setReporting(false); setPicked(null); }} />}
          {loading ? <div className="card">Loading…</div> : current?.render(props)}
        </section>
        <section className="right">
          {onPick && <div className="pick-hint">Click the map to set the location</div>}
          <MapView snap={snap} onPick={onPick} picked={picked} showReports={canSeeReports} />
          <div className="legend small">
            <span><i className="dot blue" /> Collection point</span>
            <span><i className="dot orange" /> Shelter needs</span>
            <span><i className="dot green" /> Free beds</span>
            {canSeeReports && <span><i className="dot red" /> Someone sleeping out</span>}
          </div>
          <div className="card feed">
            <h3>Live activity</h3>
            {feed.length === 0 && <div className="muted small">Changes from everyone appear here as they happen.</div>}
            {feed.map((c, i) => (
              <div key={`${c.at}-${i}`} className="feed-item">
                <span className="muted small">{new Date(c.at).toLocaleTimeString('en-IN')}</span> {c.message}
              </div>
            ))}
          </div>
        </section>
      </main>

      {toast && (
        <div className={`toast ${toast.ok ? 'ok' : 'bad'}`} role="status" onClick={() => setToast(null)}>
          {toast.message}
        </div>
      )}
    </div>
  );
}
