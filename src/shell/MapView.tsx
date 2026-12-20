// The one shared map. Fixed colours everywhere: green squares = collection
// points with items to pick up, blue = shelters and their free beds,
// red = people reported sleeping out (rescue roles only).
import { useEffect } from 'react';
import L from 'leaflet';
import { CircleMarker, MapContainer, Marker, Polyline, Popup, TileLayer, Tooltip, useMap, useMapEvents } from 'react-leaflet';
import { categoryLabel } from '../../shared/domain';
import type { LatLng } from '../../shared/domain';
import type { Snapshot } from './data';

const PICKED_ICON = L.divIcon({
  className: 'picked-pin',
  html: '<svg viewBox="0 0 34 44" aria-hidden="true"><path d="M17 43C17 43 32 27 32 16.5A15 15 0 0 0 2 16.5C2 27 17 43 17 43z" fill="#c9403a" stroke="#fff" stroke-width="2"/><circle cx="17" cy="16.5" r="5.5" fill="#fff"/></svg>',
  iconSize: [34, 44],
  iconAnchor: [17, 43],
  tooltipAnchor: [0, -40],
});

/** A coloured marker with a number in it. */
const mark = (look: string, n: number | string, size: number) => L.divIcon({ className: `mark ${look}`, html: String(n), iconSize: [size, size], iconAnchor: [size / 2, size / 2] });

const DELHI: [number, number] = [28.62, 77.2];

function ClickToPick({ onPick }: { onPick?: (lat: number, lng: number) => void }) {
  useMapEvents({ click: (e) => onPick?.(e.latlng.lat, e.latlng.lng) });
  return null;
}

const moves = () => !window.matchMedia('(prefers-reduced-motion: reduce)').matches;

/** Tells where the middle of the map is, after each move. */
function TellCenter({ onMoved }: { onMoved?: (at: { lat: number; lng: number }) => void }) {
  const map = useMapEvents({
    moveend: () => {
      const c = map.getCenter();
      onMoved?.({ lat: c.lat, lng: c.lng });
    },
  });
  return null;
}

function PanTo({ at, zoom = 14 }: { at?: { lat: number; lng: number } | null; zoom?: number }) {
  const map = useMap();
  useEffect(() => {
    if (at) map.flyTo([at.lat, at.lng], Math.max(map.getZoom(), zoom), { duration: 0.8, animate: moves() });
  }, [map, at, zoom]);
  return null;
}

/**
 * On a phone one finger scrolls the page past the map; two fingers move and
 * zoom it. While a place is being picked, one finger moves the map too.
 */
function TouchDrag({ on }: { on: boolean }) {
  const map = useMap();
  useEffect(() => {
    if (on || !window.matchMedia('(pointer: coarse)').matches) {
      map.dragging.enable();
      return;
    }
    // One finger scrolls the page; two fingers move the map. Say so, as Google Maps does.
    map.dragging.disable();
    const box = map.getContainer();
    let timer: ReturnType<typeof setTimeout> | undefined;
    const hint = (e: TouchEvent) => {
      clearTimeout(timer);
      if (e.touches.length !== 1) {
        box.classList.remove('two-fingers');
        return;
      }
      box.classList.add('two-fingers');
      timer = setTimeout(() => box.classList.remove('two-fingers'), 1200);
    };
    box.addEventListener('touchmove', hint, { passive: true });
    return () => {
      box.removeEventListener('touchmove', hint);
      clearTimeout(timer);
      box.classList.remove('two-fingers');
    };
  }, [map, on]);
  return null;
}

/** Shows the whole way when a run starts or changes. */
function ShowWays({ ways }: { ways: { id: string; from: LatLng; to: LatLng }[] }) {
  const map = useMap();
  const key = ways.map((w) => `${w.id}:${w.to.lat},${w.to.lng}`).join('|');
  useEffect(() => {
    if (ways.length) map.flyToBounds(L.latLngBounds(ways.flatMap((w) => [w.from, w.to])), { padding: [48, 48], maxZoom: 14, duration: 0.8, animate: moves() });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [map, key]);
  return null;
}

/** Leaflet measures itself once; tell it when the space around it changes. */
function FitBox() {
  const map = useMap();
  useEffect(() => {
    const watch = new ResizeObserver(() => map.invalidateSize({ pan: false }));
    watch.observe(map.getContainer());
    return () => watch.disconnect();
  }, [map]);
  return null;
}

export function MapView({
  snap,
  ways = [],
  onPick,
  picked,
  home,
  userLocation,
  userLabel = 'You',
  aim,
  adjusting = false,
  onMoved,
  layers = { pickup: true, beds: true, reports: false },
}: {
  snap: Snapshot;
  ways?: { id: string; from: LatLng; to: LatLng }[];
  onPick?: (lat: number, lng: number) => void;
  picked?: { lat: number; lng: number } | null;
  /** The place this page is about. */
  home?: { lat: number; lng: number } | null;
  userLocation?: { lat: number; lng: number } | null;
  userLabel?: string;
  /** Zoom in close here: where someone is setting their spot. */
  aim?: { lat: number; lng: number } | null;
  /** The map moves under a fixed pin: one finger drags it on a phone too. */
  adjusting?: boolean;
  onMoved?: (at: { lat: number; lng: number }) => void;
  /** Which markers to draw. */
  layers?: { pickup: boolean; beds: boolean; reports: boolean };
}) {
  const openReports = snap.reports.filter((r) => r.status === 'OPEN' || r.status === 'HELD');
  return (
    <MapContainer center={DELHI} zoom={11} className="map" scrollWheelZoom>
      <TileLayer
        attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
        url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
      />
      <FitBox />
      <TouchDrag on={!!onPick || adjusting} />
      <TellCenter onMoved={onMoved} />
      <ShowWays ways={ways} />
      <ClickToPick onPick={onPick} />
      {/* Whichever changed last wins; when all are there at the start, the last one here. */}
      <PanTo at={userLocation} />
      <PanTo at={home} zoom={13} />
      <PanTo at={picked} />
      <PanTo at={aim} zoom={16} />

      {ways.map((w) => (
        <Polyline key={w.id} positions={[[w.from.lat, w.from.lng], [w.to.lat, w.to.lng]]} pathOptions={{ color: '#1b8256', weight: 5, lineCap: 'round', dashArray: '1 11' }} />
      ))}

      {layers.pickup && snap.points.filter((p) => !p.closed).map((p) => {
        const items = snap.stock.filter((s) => s.pointId === p.id && s.quantity > 0);
        const total = items.reduce((n, s) => n + s.quantity, 0);
        return (
          <Marker key={p.id} position={[p.lat, p.lng]} alt={`${p.name}: ${total} items`} icon={mark(`pickup${total ? '' : ' empty-stock'}`, total || '', 26)}>
            <Tooltip>{p.name}</Tooltip>
            <Popup>
              <strong>{p.name}</strong>
              <div className="muted">Collection point · {p.area}</div>
              {items.length ? <ul>{items.map((s) => <li key={s.id}>{s.quantity} {categoryLabel(s.category)}</li>)}</ul> : <div>Nothing in stock</div>}
            </Popup>
          </Marker>
        );
      })}

      {layers.beds && snap.shelters.filter((s) => !s.closed).map((s) => {
        const open = snap.needs.filter((n) => n.shelterId === s.id && n.openQty > 0);
        const beds = s.bedsFree ?? null;
        return (
          <Marker key={s.id} position={[s.lat, s.lng]} alt={`${s.name}: ${beds ?? 0} beds free`} icon={mark(`beds${s.approved ? '' : ' unverified'}`, s.approved ? (beds ?? 0) : '?', 30)}>
            <Tooltip>{s.name}</Tooltip>
            <Popup>
              <strong>{s.name}</strong>
              <div className="muted">Shelter · {s.area} {s.approved ? '' : '· awaiting verification'}</div>
              {beds !== null && <div>{beds} of {s.bedsTotal ?? '?'} beds free{s.warmWater === false ? ' · no warm water' : ''}</div>}
              {typeof s.minTempTonight === 'number' && <div>Tonight’s low: {Math.round(s.minTempTonight)}°C{s.tempSimulated ? ' (simulated)' : ''}</div>}
              {open.length ? <ul>{open.map((n) => <li key={n.id}>needs {n.openQty} {categoryLabel(n.category)}</li>)}</ul> : <div>All needs covered</div>}
              <div className="muted small">Shown to about 1 km. The exact address is shared after you claim a run.</div>
            </Popup>
          </Marker>
        );
      })}

      {layers.reports &&
        openReports.map((r) => (
          <Marker key={r.id} position={[r.lat, r.lng]} alt={`${r.headCount} sleeping out`} icon={mark(`out ${r.status === 'HELD' ? 'held' : 'open'}`, r.headCount, 28)}>
            <Tooltip>{r.headCount} sleeping out</Tooltip>
            <Popup>
              <strong>{r.headCount} {r.headCount === 1 ? 'person' : 'people'} sleeping out</strong>
              <div>{r.note}</div>
              <div className="muted small">{r.status === 'HELD' ? `Beds held by ${r.rescuerName}` : 'Open: tap Help with rescues to help'}{r.medical ? ' · medical warning' : ''}</div>
            </Popup>
          </Marker>
        ))}

      {userLocation && !adjusting && (
        <CircleMarker
          key={`user-${userLocation.lat}-${userLocation.lng}`}
          center={[userLocation.lat, userLocation.lng]}
          radius={8}
          pathOptions={{ color: '#ffffff', weight: 3, fillColor: '#20392f', fillOpacity: 1 }}
        >
          <Tooltip permanent direction="right" offset={[10, 0]} className="you-label">{userLabel}</Tooltip>
        </CircleMarker>
      )}

      {picked && (
        <Marker
          key={`picked-${picked.lat}-${picked.lng}`}
          position={[picked.lat, picked.lng]}
          icon={PICKED_ICON}
          zIndexOffset={1000}
          draggable={!!onPick}
          eventHandlers={
            onPick
              ? {
                  dragend: (e) => {
                    const ll = (e.target as L.Marker).getLatLng();
                    onPick(ll.lat, ll.lng);
                  },
                }
              : undefined
          }
        >
          <Tooltip permanent direction="top">{onPick ? 'Drag to adjust' : 'Picked location'}</Tooltip>
        </Marker>
      )}
    </MapContainer>
  );
}
