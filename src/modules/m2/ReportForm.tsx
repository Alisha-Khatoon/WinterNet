// M2 · Anyone signed in: report someone sleeping out in the cold.
import { useEffect, useRef, useState } from 'react';
import { client, note, run } from '../../shell/data';
import type { ViewProps } from '../../shell/data';
import { findLocation, reversePlace, roughWarning } from '../../shell/location';
import { Card } from '../../shell/ui';

type Spot = { lat: number; lng: number };

/**
 * The report has one location: `picked`, the pin on the map. GPS and map clicks
 * both set it through the app, so the latest choice wins and the pin is what is sent.
 */
export function ReportForm({ notify, picked: at, onLocate, onDone }: ViewProps & { onLocate: (at: Spot) => void; onDone: () => void }) {
  const [count, setCount] = useState(1);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [place, setPlace] = useState<{ key: string; name: string } | null>(null);
  // Set when "Use my location" only got a rough guess; a map click clears it.
  const [rough, setRough] = useState<{ key: string; text: string } | null>(null);
  // A search belongs to the pin it started from; moving the pin ends it.
  const [search, setSearch] = useState<{ from: Spot | null } | null>(null);
  const finding = !!search && search.from === at;
  const cancelSearch = useRef<(() => void) | null>(null);
  useEffect(() => () => cancelSearch.current?.(), [at]);
  const atKey = at ? `${at.lat.toFixed(4)},${at.lng.toFixed(4)}` : '';
  useEffect(() => {
    if (!at) return;
    let live = true;
    void reversePlace(at.lat, at.lng).then((name) => {
      if (live && name) setPlace({ key: atKey, name });
    });
    return () => { live = false; };
  }, [at, atKey]);
  const placeLabel = place?.key === atKey ? `${place.name} (${atKey})` : atKey;
  const useMyLocation = () => {
    setSearch({ from: at });
    cancelSearch.current = findLocation(
      (spot, accuracyM) => {
        setSearch(null);
        onLocate(spot);
        const text = roughWarning(accuracyM);
        setRough(text ? { key: `${spot.lat.toFixed(4)},${spot.lng.toFixed(4)}`, text } : null);
      },
      () => { setSearch(null); notify(note(false, 'Could not get your location; click the map instead')); },
    );
  };
  return (
    <Card title="Report someone sleeping out in the cold" className="report-card">
      <div className="alert danger small">If someone is unconscious, injured or in danger, call 112 first.</div>
      <div className="form">
        <div className="row">
          <button className="ghost small" disabled={finding} onClick={useMyLocation}>{finding ? 'Finding you…' : '📍 Use my location'}</button>
          <span className="muted small">{at ? `Location set: ${placeLabel}. Wrong spot? Click the map.` : 'or click the map'}</span>
        </div>
        {rough && rough.key === atKey && <div className="alert small">⚠️ {rough.text}</div>}
        <label className="small">How many people?</label>
        <input type="number" min={1} max={50} value={count} onChange={(e) => setCount(Number(e.target.value))} />
        <input placeholder="Where exactly? (e.g. under the flyover near the bus stop)" maxLength={200} value={text} onChange={(e) => setText(e.target.value)} />
        <p className="muted small">No names or photos, please. The report disappears after 6 hours.</p>
        <div className="row">
          <button
            disabled={busy || !at}
            onClick={async () => {
              setBusy(true);
              const r = await run(client.mutations.reportStreet({ lat: at!.lat, lng: at!.lng, headCount: count, note: text }));
              notify(r);
              setBusy(false);
              if (r.ok) onDone();
            }}
          >
            Send report
          </button>
          <button className="ghost" onClick={onDone}>Cancel</button>
        </div>
      </div>
    </Card>
  );
}
