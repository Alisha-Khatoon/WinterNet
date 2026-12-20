// The signed-in app: one or two pages per role, with the shared map beside the
// ones that need it. Each page is put together from the modules' screens.
import { useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { fetchAuthSession, getCurrentUser, signOut } from 'aws-amplify/auth';
import type { Role } from '../../shared/domain';
import { useSnapshot } from './data';
import type { Change, ViewProps } from './data';
import { AccountMenu } from './AccountMenu';
import { Clothesline, Icon, Logo, Waiting } from './look';
import { MapView } from './MapView';
import { PickTools } from './PickTools';
import { ResetDemo } from './ResetDemo';
import { Tabs, Toast } from './ui';
import { forgetKept, hashOf, readHash, useKept } from './where';
import type { Extra } from './where';
import { RunsPage } from '../modules/m1/RunsPage';
import { StockPage } from '../modules/m1/StockPage';
import { ShelterPage } from '../modules/m1/ShelterPage';
import { CoordinatorPage, Totals } from '../modules/m1/CoordinatorPage';
import { RescueTab } from '../modules/m2/RescueTab';
import { ReportForm } from '../modules/m2/ReportForm';
import { ColdBanner } from '../modules/m3/ColdBanner';
import { ColdAlertPage } from '../modules/m3/ColdAlertPage';

type Spot = { lat: number; lng: number };
import { DEMO_MODE } from '../demoAccounts';

type LocateProps = { userLocation: { lat: number; lng: number } | null; onUserLocate: (at: { lat: number; lng: number } | null) => void };
export type PageProps = ViewProps & LocateProps & { feed: Change[] };
type Page = { id: string; label: string; icon: 'route' | 'bed' | 'box' | 'house' | 'shield' | 'speaker'; map: boolean; /** The button at the top right that makes a new one of these. */ add?: string; render: (p: PageProps) => ReactNode; /** Above the page and its map. */ top?: (p: PageProps) => ReactNode };

const PAGES: Record<Role, Page[]> = {
  VOLUNTEER: [
    { id: 'runs', label: 'Deliver items', icon: 'route', map: true, render: (p) => <RunsPage {...p} /> },
    { id: 'rescue', label: 'Help with rescues', icon: 'bed', map: true, render: (p) => <RescueTab {...p} /> },
  ],
  COLLECTOR: [{ id: 'stock', label: 'Stock', icon: 'box', map: true, add: 'New point', render: (p) => <StockPage {...p} /> }],
  SHELTER: [{ id: 'shelter', label: 'Shelter', icon: 'house', map: true, add: 'New shelter', render: (p) => <ShelterPage {...p} /> }],
  ADMIN: [
    { id: 'tonight', label: 'Tonight', icon: 'shield', map: true, top: (p) => <Totals snap={p.snap} />, render: (p) => <CoordinatorPage {...p} /> },
    { id: 'cold', label: 'Cold alert', icon: 'speaker', map: false, render: (p) => <ColdAlertPage {...p} /> },
  ],
};

const NONE: Page[] = [];

/** What the map shows first on each page; the legend chips turn each layer on or off. */
type Layer = 'pickup' | 'beds' | 'out';
const LAYERS: Record<string, Layer[]> = { runs: ['pickup', 'beds'], rescue: ['out', 'beds'] };
const ALL_LAYERS: Layer[] = ['pickup', 'beds', 'out'];
const ROLE_LABEL: Record<Role, string> = { VOLUNTEER: 'Volunteer', COLLECTOR: 'Collection point', SHELTER: 'Shelter', ADMIN: 'Coordinator' };

export function RoleApp({ initialReporting = false, onConsumeReportIntent }: { initialReporting?: boolean; onConsumeReportIntent?: () => void } = {}) {
  // Ask Auth directly, not useAuthenticator(): its `user` is still undefined right
  // after sign-in, and its `signOut` can be ignored after a "Try it as" login.
  const [me, setMe] = useState<{ userId: string; loginId: string; name: string } | null>(null);
  const [roles, setRoles] = useState<Role[] | null>(null);
  const [role, setRole] = useState<Role | null>(null);
  const [pageId, setPageId] = useState<string>('');
  const [reporting, setReporting] = useState(initialReporting);
  const [adding, setAdding] = useState(false);
  const [toast, setToast] = useState<Change | null>(null);
  const [pickFn, setPickFn] = useState<((lat: number, lng: number) => void) | null>(null);
  const [picked, setPicked] = useState<{ lat: number; lng: number } | null>(null);
  const [home, setHome] = useState<{ lat: number; lng: number } | null>(null);
  const [userLocation, setUserLocation] = useKept<Spot | null>('spot', null);
  // A volunteer setting their spot: a pin stays in the middle and the map moves under it.
  const [adjust, setAdjust] = useState<{ aim: Spot; center: Spot } | null>(null);
  const view = useRef<Spot>({ lat: 28.62, lng: 77.2 }); // the middle of the map now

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
      // A coordinator can look at every role's pages (handy for the demo).
      const r: Role[] = groups.includes('ADMIN') ? ['ADMIN', 'VOLUNTEER', 'COLLECTOR', 'SHELTER'] : (groups.filter((g) => g in PAGES) as Role[]);
      setRoles(r);
      if (r[0]) show(r, readHash(), true);
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /** Shows what the address asks for, if this account may see it; else its first page. */
  function show(list: Role[], want: ReturnType<typeof readHash>, first = false) {
    const r = want.role && list.includes(want.role) ? want.role : list[0];
    const pages = PAGES[r];
    const page = pages.find((p) => p.id === want.page) ?? pages[0];
    const mine = want.role === r;
    setRole(r);
    setPageId(page.id);
    setAdjust(null);
    pickOnMap(null);
    // Signing in to request a rescue opens the form whatever the address says.
    if (!(first && initialReporting)) setReporting(mine && want.extra === 'report');
    setAdding(mine && want.extra === 'new' && !!page.add);
  }

  // Back and Forward: show the page the address now names.
  useEffect(() => {
    if (!roles?.length) return;
    const back = () => show(roles, readHash());
    window.addEventListener('popstate', back);
    return () => window.removeEventListener('popstate', back);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [roles]);

  // Keep the address in step with what is shown. A new tab or form is a new
  // step for Back; closing a form goes back instead of adding a step.
  useEffect(() => {
    if (!role || !pageId) return;
    const extra: Extra = reporting ? 'report' : adding ? 'new' : null;
    const hash = hashOf(role, pageId, PAGES[role].length === 1, extra);
    const now = window.location.hash;
    if (now === hash) return;
    const state = window.history.state as { winternet?: number; from?: string } | null;
    if (!readHash(now).role) window.history.replaceState({ winternet: 0 }, '', hash); // first page after signing in
    else if (state?.from === hash && readHash(now).extra) window.history.back(); // a form was closed
    else window.history.pushState({ winternet: (state?.winternet ?? 0) + 1, from: now }, '', hash);
  }, [role, pageId, reporting, adding]);

  useEffect(() => {
    // Errors stay until they are dismissed (or replaced by the next message).
    if (!toast?.ok) return;
    const t = setTimeout(() => setToast(null), 6000);
    return () => clearTimeout(t);
  }, [toast]);

  // On a phone the map sits below the page. While a form waits for a place on
  // the map, the map moves above it (see .picking) and comes into view.
  const picking = reporting || !!pickFn;
  const [layerChoice, setLayerChoice] = useState<{ page: string; on: Layer[] } | null>(null);
  const layers = picking ? ALL_LAYERS : layerChoice?.page === pageId ? layerChoice.on : (LAYERS[pageId] ?? ALL_LAYERS);
  const flipLayer = (l: Layer) => setLayerChoice({ page: pageId, on: layers.includes(l) ? layers.filter((x) => x !== l) : [...layers, l] });
  const adjusting = !!adjust;
  const mapSide = useRef<HTMLElement>(null);
  useEffect(() => {
    if ((picking || adjusting) && window.matchMedia('(max-width: 820px)').matches) mapSide.current?.scrollIntoView({ behavior: 'smooth' });
  }, [picking, adjusting]);
  const startAdjust = (at: Spot) => setAdjust({ aim: at, center: at });
  const moved = (at: Spot) => {
    view.current = at;
    // Flying to the place ends a few metres off: that is not a move of theirs.
    setAdjust((a) => (!a || (Math.abs(at.lat - a.aim.lat) < 1e-4 && Math.abs(at.lng - a.aim.lng) < 1e-4) ? a : { ...a, center: at }));
  };

  const pickOnMap = (fn: ((lat: number, lng: number) => void) | null) => {
    setPicked(null);
    setPickFn(() => fn);
  };
  const choose = (r: Role, page = PAGES[r][0].id) => {
    setRole(r);
    setPageId(page);
    setAdjust(null);
    pickOnMap(null);
    setReporting(false);
    setAdding(false);
  };
  const props: PageProps = {
    userId: me?.userId ?? '',
    roles: roles ?? [],
    snap,
    notify: setToast,
    reload,
    pickOnMap,
    picked,
    adding,
    setAdding,
    showOnMap: setHome,
    userLocation,
    onUserLocate: setUserLocation,
    feed,
  };
  const pages = role ? PAGES[role] : NONE;
  const current = pages.find((p) => p.id === pageId) ?? pages[0] ?? null;
  const showMap = picking || !!current?.map;
  // The way from the collection point to the shelter, for your own runs.
  const ways = role !== 'VOLUNTEER' ? [] : snap.pickups.filter((p) => p.volunteerId === me?.userId && (p.status === 'CLAIMED' || p.status === 'PICKED_UP')).flatMap((p) => {
    const from = snap.points.find((x) => x.id === p.pointId);
    const to = snap.shelters.find((x) => x.id === p.shelterId);
    return from && to ? [{ id: p.id, from, to }] : [];
  });
  // Map taps go to the report form, or to whichever page asked.
  const onPick = picking ? (lat: number, lng: number) => { setPicked({ lat, lng }); pickFn?.(lat, lng); } : undefined;

  return (
    <div className={`app${pages.length > 1 ? ' has-tabs' : ''}`}>
      <header>
        <div className="top">
          <button className="brand" aria-label="WinterNet, first page" onClick={() => role && choose(role)}><Logo /><span className="brand-name">WinterNet</span></button>
          <Tabs pages={pages} current={reporting ? undefined : current?.id} onChoose={(id) => { if (role) choose(role, id); window.scrollTo(0, 0); }} />
          {current?.add && (
            <button className="white push add-place" aria-label={current.add} title={current.add} disabled={adding && !reporting} onClick={() => { pickOnMap(null); setReporting(false); setAdding(true); window.scrollTo({ top: 0, behavior: 'smooth' }); }}>
              <Icon name="plus" /><span className="wide-only">{current.add}</span>
            </button>
          )}
          <button className="rescue push" disabled={reporting} onClick={() => { pickOnMap(null); setAdding(false); setReporting(true); }}>
            <span className="wide-only">Request help</span><span className="phone-only">Get help</span>
          </button>
          <AccountMenu name={me?.name || 'Account'} email={me?.loginId ?? ''} role={role} roles={roles ?? []} labels={ROLE_LABEL} onRole={choose} onSignOut={() => { forgetKept(); void signOut(); }}>
            {DEMO_MODE && roles?.includes('ADMIN') && <ResetDemo notify={setToast} />}
          </AccountMenu>
        </div>
        <Clothesline />
      </header>

      <main className={showMap ? 'with-map' : ''}>
        {!loading && !reporting && current?.top && <div className="span">{current.top(props)}</div>}
        <div className="page">
          {roles?.length === 0 && <div className="note">Your account has no role yet. Sign out and back in, or ask a coordinator to add you.</div>}
          {!picking && role && role !== 'ADMIN' && <ColdBanner compact authMode="userPool" alerts={snap.alerts} onLocate={setUserLocation} />}
          {/* A new key for each page, so its cards come in one after the other. */}
          <div className="page-in" key={reporting ? 'report' : loading ? 'loading' : `${role} ${current?.id}`}>
            {reporting ? (
              <ReportForm {...props} onDone={() => { setReporting(false); setPicked(null); }} />
            ) : loading ? (
              roles?.length !== 0 && <Waiting />
            ) : (
              current?.render(props)
            )}
          </div>
        </div>
        {showMap && (
          <aside className={`map-side${picking ? ' picking' : ''}`} ref={mapSide} aria-label="Map">
            {onPick ? (
              <PickTools key="pick" picked={picked} onPick={onPick} notify={setToast} />
            ) : (
              // A volunteer's search says where they are, for the nearest runs; elsewhere it only moves the map.
              role === 'VOLUNTEER' ? (
                <PickTools
                  key="me"
                  label="Where are you?"
                  at={adjust ? adjust.center : userLocation}
                  picked={userLocation ?? home}
                  onPick={(lat, lng) => startAdjust({ lat, lng })}
                  onLocate={startAdjust}
                  onClear={() => {
                    setAdjust(null);
                    setUserLocation(null);
                  }}
                  notify={setToast}
                />
              ) : (
                <PickTools key="look" picked={home ?? userLocation} onPick={(lat, lng) => setHome({ lat, lng })} onLocate={setUserLocation} onClear={() => undefined} notify={setToast} />
              )
            )}
            <div className="map-box">
              <MapView
                ways={ways}
                snap={snap}
                onPick={onPick}
                picked={picked}
                home={home}
                userLocation={userLocation}
                aim={adjust?.aim}
                adjusting={adjusting && !picking}
                onMoved={moved}
                layers={{ pickup: layers.includes('pickup'), beds: layers.includes('beds'), reports: !!canSeeReports && layers.includes('out') }}
              />
              {adjust && !picking ? (
                <>
                  <svg className="center-pin" viewBox="0 0 34 44" aria-hidden="true"><path d="M17 43C17 43 32 27 32 16.5A15 15 0 0 0 2 16.5C2 27 17 43 17 43z" fill="#c9403a" stroke="#fff" strokeWidth="2" /><circle cx="17" cy="16.5" r="5.5" fill="#fff" /></svg>
                  <div className="adjust-bar">
                    <span className="fill small">Move the map to your spot</span>
                    <button className="round soft" aria-label="Cancel" title="Cancel" onClick={() => setAdjust(null)}><Icon name="close" /></button>
                    <button onClick={() => { setUserLocation(adjust.center); setAdjust(null); }}>Confirm</button>
                  </div>
                </>
              ) : role === 'VOLUNTEER' && !picking && (
                <button className="white map-chip" onClick={() => startAdjust(userLocation ?? view.current)}><Icon name="pin" />{userLocation ? 'Move' : 'Set on map'}</button>
              )}
              {!picking && !adjust && (
                <div className="legend" role="group" aria-label="Show on map">
                  {([['pickup', 'Pick up'], ['beds', 'Free beds'], ...(canSeeReports ? [['out', 'Sleeping out']] : [])] as [Layer, string][]).map(([l, name]) => (
                    <button key={l} aria-pressed={layers.includes(l)} title={layers.includes(l) ? `Hide ${name.toLowerCase()}` : `Show ${name.toLowerCase()}`} onClick={() => flipLayer(l)}>
                      <i className={l} />{name}
                    </button>
                  ))}
                </div>
              )}
            </div>
          </aside>
        )}
      </main>

      <Toast toast={toast} onClose={() => setToast(null)} />
    </div>
  );
}
