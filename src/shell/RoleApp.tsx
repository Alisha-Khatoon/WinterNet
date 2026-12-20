// The signed-in app: one set of at most three tabs per role, the shared map,
// and the coordinators' live activity feed. Each tab is a screen from one module.
import { useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { fetchAuthSession, getCurrentUser, signOut } from 'aws-amplify/auth';
import type { Role } from '../../shared/domain';
import { note, useSnapshot } from './data';
import type { Change, ViewProps } from './data';
import { AccountMenu } from './AccountMenu';
import { findLocation, searchPlaces } from './location';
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
import { DEMO_MODE } from '../demoAccounts';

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
    ...(DEMO_MODE ? [{ id: 'demo', label: 'Demo', render: (p: ViewProps) => <DemoTab {...p} /> }] : []),
  ],
};

const ROLE_LABEL: Record<Role, string> = { VOLUNTEER: 'Volunteer', COLLECTOR: 'Collection point', SHELTER: 'Shelter', ADMIN: 'Coordinator' };

function PickTools({ onPick, onError }: { onPick: (lat: number, lng: number) => void; onError: (msg: string) => void }) {
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<{ label: string; lat: number; lng: number }[]>([]);
  const [searching, setSearching] = useState(false);
  const [locating, setLocating] = useState(false);
  const cancelLocate = useRef<(() => void) | null>(null);
  useEffect(() => () => cancelLocate.current?.(), []);

  return (
    <div className="pick-tools">
      <div className="pick-hint">Click the map, search a place, or use your location (drag the green pin to fine-tune)</div>
      <form
        className="row pick-search"
        onSubmit={async (e) => {
          e.preventDefault();
          if (!query.trim()) return;
          setSearching(true);
          const res = await searchPlaces(query);
          setResults(res);
          setSearching(false);
          if (res.length === 0) onError('No matching places found; try another search or click the map');
        }}
      >
        <input placeholder="Search place or address…" value={query} onChange={(e) => setQuery(e.target.value)} />
        <button type="submit" className="small" disabled={searching}>{searching ? 'Searching…' : 'Find'}</button>
        <button
          type="button"
          className="ghost small"
          disabled={locating}
          onClick={() => {
            cancelLocate.current?.();
            setLocating(true);
            cancelLocate.current = findLocation(
              (at) => {
                setLocating(false);
                setResults([]);
                onPick(at.lat, at.lng);
              },
              () => {
                setLocating(false);
                onError('Could not get your location; search or click the map');
              },
            );
          }}
        >
          {locating ? 'Finding…' : '📍 Use my location'}
        </button>
      </form>
      {results.length > 0 && (
        <div className="pick-results">
          {results.map((r, i) => (
            <button
              key={`${r.lat}-${r.lng}-${i}`}
              type="button"
              className="ghost small"
              onClick={() => {
                onPick(r.lat, r.lng);
                setResults([]);
              }}
            >
              📍 {r.label}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

export function RoleApp({ initialReporting = false, onConsumeReportIntent }: { initialReporting?: boolean; onConsumeReportIntent?: () => void } = {}) {
  // Ask Auth directly, not useAuthenticator(): its `user` is still undefined right
  // after sign-in, and its `signOut` can be ignored after a "Try a role" login.
  const [me, setMe] = useState<{ userId: string; loginId: string; name: string } | null>(null);
  const [roles, setRoles] = useState<Role[] | null>(null);
  const [role, setRole] = useState<Role | null>(null);
  const [tab, setTab] = useState<string>('');
  const [reporting, setReporting] = useState(initialReporting);
  const [toast, setToast] = useState<Change | null>(null);
  const [pickFn, setPickFn] = useState<((lat: number, lng: number) => void) | null>(null);
  const [picked, setPicked] = useState<{ lat: number; lng: number } | null>(null);
  const [userLocation, setUserLocation] = useState<{ lat: number; lng: number } | null>(null);

  useEffect(() => {
    if (initialReporting) onConsumeReportIntent?.();
  }, [initialReporting, onConsumeReportIntent]);
  const canSeeReports = roles && roles.some((r) => r !== 'COLLECTOR');
  const { snap, loading, feed, reload } = useSnapshot(canSeeReports);

  useEffect(() => {
    void Promise.all([getCurrentUser(), fetchAuthSession()]).then(([user, s]) => {
      const loginId = user.signInDetails?.loginId ?? '';
      // The name typed at sign-up; accounts without one show the start of their email.
      const name = s.tokens?.idToken?.payload.preferred_username;
      setMe({ userId: user.userId, loginId, name: typeof name === 'string' && name.trim() ? name : loginId.split('@')[0] });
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
    // Errors stay until they are dismissed (or replaced by the next message).
    if (!toast?.ok) return;
    const t = setTimeout(() => setToast(null), 6000);
    return () => clearTimeout(t);
  }, [toast]);

  // On a phone the map sits below the tab. While a form waits for a tap on the
  // map, the map moves above the tab (see .picking) and comes into view.
  const picking = reporting || !!pickFn;
  const mapSide = useRef<HTMLElement>(null);
  useEffect(() => {
    if (picking && window.matchMedia('(max-width: 900px)').matches) mapSide.current?.scrollIntoView();
  }, [picking]);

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
  const props: ViewProps & { onUserLocate?: (at: { lat: number; lng: number } | null) => void } = {
    userId: me?.userId ?? '',
    roles: roles ?? [],
    snap,
    notify: setToast,
    reload,
    pickOnMap,
    picked,
    onUserLocate: setUserLocation,
  };
  // Their own role, not the one a coordinator is looking at ("View as").
  const myRole = !roles ? '' : roles.includes('ADMIN') ? ROLE_LABEL.ADMIN : roles.map((r) => ROLE_LABEL[r]).join(', ') || 'No role yet';
  const current = role ? TABS[role].find((t) => t.id === tab) ?? TABS[role][0] : null;
  // Map clicks go to the report form, or to whichever screen asked.
  const onPick = picking ? (lat: number, lng: number) => { setPicked({ lat, lng }); pickFn?.(lat, lng); } : undefined;

  return (
    <div className="app">
      <header>
        <div className="brand">
          <span className="logo">🧣</span>
          <h1>WinterNet</h1>
        </div>
        <div className="who">
          <button className="report-btn" onClick={() => { pickOnMap(null); setReporting(true); }}>Report someone sleeping out</button>
          <AccountMenu name={me?.name || 'Account'} role={myRole} email={me?.loginId ?? ''} onSignOut={() => void signOut()} />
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

      {role && role !== 'ADMIN' && <ColdBanner compact authMode="userPool" alerts={snap.alerts} onLocate={setUserLocation} />}

      <main>
        <section className="left">
          {reporting && <ReportForm {...props} onLocate={setPicked} onDone={() => { setReporting(false); setPicked(null); }} />}
          {loading ? <div className="card">Loading…</div> : current?.render(props)}
        </section>
        <section className={`right${picking ? ' picking' : ''}`} ref={mapSide}>
          {onPick && <PickTools onPick={onPick} onError={(msg) => setToast(note(false, msg))} />}
          <MapView snap={snap} onPick={onPick} picked={picked} userLocation={userLocation} showReports={!!canSeeReports} />
          <div className="legend small">
            <span><i className="dot blue" /> Collection point</span>
            <span><i className="dot orange" /> Shelter needs</span>
            <span><i className="dot green" /> Free beds</span>
            {canSeeReports && <span><i className="dot red" /> Someone sleeping out</span>}
          </div>
          {role === 'ADMIN' && (
            <div className="card feed">
              <h3>Live activity</h3>
              {feed.length === 0 && <div className="muted small">Changes from everyone appear here as they happen.</div>}
              {feed.map((c, i) => (
                <div key={`${c.at}-${i}`} className="feed-item">
                  <span className="muted small">{new Date(c.at).toLocaleTimeString('en-IN')}</span> {c.activity ?? c.message}
                </div>
              ))}
            </div>
          )}
        </section>
      </main>

      {toast && (
        <div className={`toast ${toast.ok ? 'ok' : 'bad'}`} role={toast.ok ? 'status' : 'alert'} onClick={() => setToast(null)}>
          <span>{toast.message}</span>
          {!toast.ok && <button aria-label="Dismiss">✕</button>}
        </div>
      )}
    </div>
  );
}
