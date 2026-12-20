// The one shared map. Fixed colours everywhere: blue = collection points,
// orange = shelter needs, green ring = shelters with free beds,
// red = people reported sleeping out (rescue roles only).
import { useEffect } from 'react';
import L from 'leaflet';
import { CircleMarker, MapContainer, Marker, Popup, TileLayer, Tooltip, useMap, useMapEvents } from 'react-leaflet';
import { categoryLabel } from '../../shared/domain';
import type { Snapshot } from './data';

const PICKED_ICON = L.divIcon({
  className: 'picked-pin',
  iconSize: [18, 18],
  iconAnchor: [9, 9],
});

const DELHI: [number, number] = [28.62, 77.2];

function ClickToPick({ onPick }: { onPick?: (lat: number, lng: number) => void }) {
  useMapEvents({ click: (e) => onPick?.(e.latlng.lat, e.latlng.lng) });
  return null;
}

function PanTo({ at }: { at?: { lat: number; lng: number } | null }) {
  const map = useMap();
  useEffect(() => {
    if (at) map.setView([at.lat, at.lng], Math.max(map.getZoom(), 14));
  }, [map, at]);
  return null;
}

export function MapView({
  snap,
  onPick,
  picked,
  userLocation,
  showReports,
}: {
  snap: Snapshot;
  onPick?: (lat: number, lng: number) => void;
  picked?: { lat: number; lng: number } | null;
  userLocation?: { lat: number; lng: number } | null;
  showReports: boolean;
}) {
  const openReports = snap.reports.filter((r) => r.status === 'OPEN' || r.status === 'HELD');
  return (
    <MapContainer center={DELHI} zoom={11} className="map" scrollWheelZoom>
      <TileLayer
        attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
        url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
      />
      <ClickToPick onPick={onPick} />
      <PanTo at={picked ?? userLocation} />

      {snap.points.filter((p) => !p.closed).map((p) => {
        const items = snap.stock.filter((s) => s.pointId === p.id && s.quantity > 0);
        const total = items.reduce((n, s) => n + s.quantity, 0);
        return (
          <CircleMarker
            key={p.id}
            center={[p.lat, p.lng]}
            radius={7 + Math.min(10, total / 10)}
            pathOptions={{ color: '#1d4ed8', fillColor: '#3b82f6', fillOpacity: total ? 0.8 : 0.2 }}
          >
            <Tooltip>{p.name}</Tooltip>
            <Popup>
              <strong>{p.name}</strong>
              <div className="muted">Collection point · {p.area}</div>
              {items.length ? <ul>{items.map((s) => <li key={s.id}>{s.quantity} {categoryLabel(s.category)}</li>)}</ul> : <div>Nothing in stock</div>}
            </Popup>
          </CircleMarker>
        );
      })}

      {snap.shelters.filter((s) => !s.closed).map((s) => {
        const open = snap.needs.filter((n) => n.shelterId === s.id && n.openQty > 0);
        const total = open.reduce((n, x) => n + x.openQty, 0);
        const beds = s.bedsFree ?? null;
        return (
          <CircleMarker
            key={s.id}
            center={[s.lat, s.lng]}
            radius={7 + Math.min(10, total / 10)}
            pathOptions={{
              color: !s.approved ? '#6b7280' : beds ? '#15803d' : '#c2410c',
              weight: beds ? 3 : 1.5,
              fillColor: s.approved ? '#f97316' : '#9ca3af',
              fillOpacity: total ? 0.85 : 0.25,
              dashArray: s.approved ? undefined : '4',
            }}
          >
            <Tooltip>{s.name}</Tooltip>
            <Popup>
              <strong>{s.name}</strong>
              <div className="muted">Shelter · {s.area} {s.approved ? '' : '· awaiting verification'}</div>
              {beds !== null && <div>{beds} of {s.bedsTotal ?? '?'} beds free{s.warmWater === false ? ' · no warm water' : ''}</div>}
              {typeof s.minTempTonight === 'number' && <div>Tonight’s low: {Math.round(s.minTempTonight)}°C{s.tempSimulated ? ' (simulated)' : ''}</div>}
              {open.length ? <ul>{open.map((n) => <li key={n.id}>needs {n.openQty} {categoryLabel(n.category)}</li>)}</ul> : <div>All needs covered</div>}
              <div className="muted small">Shown to about 1 km. The exact address is shared after you claim a run.</div>
            </Popup>
          </CircleMarker>
        );
      })}

      {showReports &&
        openReports.map((r) => (
          <CircleMarker key={r.id} center={[r.lat, r.lng]} radius={8} pathOptions={{ color: '#b91c1c', fillColor: '#ef4444', fillOpacity: r.status === 'HELD' ? 0.35 : 0.9 }}>
            <Tooltip>{r.headCount} sleeping out</Tooltip>
            <Popup>
              <strong>{r.headCount} {r.headCount === 1 ? 'person' : 'people'} sleeping out</strong>
              <div>{r.note}</div>
              <div className="muted small">{r.status === 'HELD' ? `Beds held by ${r.rescuerName}` : 'Open: Rescue tab to help'}{r.medical ? ' · medical warning' : ''}</div>
            </Popup>
          </CircleMarker>
        ))}

      {userLocation && (
        <CircleMarker
          key={`user-${userLocation.lat}-${userLocation.lng}`}
          center={[userLocation.lat, userLocation.lng]}
          radius={8}
          pathOptions={{ color: '#4338ca', fillColor: '#6366f1', fillOpacity: 0.9 }}
        >
          <Tooltip permanent>Selected location</Tooltip>
        </CircleMarker>
      )}

      {picked && (
        <Marker
          key={`picked-${picked.lat}-${picked.lng}`}
          position={[picked.lat, picked.lng]}
          icon={PICKED_ICON}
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
          <Tooltip permanent>{onPick ? 'Picked location (drag to adjust)' : 'Picked location'}</Tooltip>
        </Marker>
      )}
    </MapContainer>
  );
}
