// M2 · Anyone signed in: report someone sleeping out in the cold.
import { useState } from 'react';
import { client, note, run } from '../../shell/data';
import type { ViewProps } from '../../shell/data';
import { findLocation } from '../../shell/location';
import { Card } from '../../shell/ui';

export function ReportForm({ notify, picked, onDone }: ViewProps & { onDone: () => void }) {
  const [count, setCount] = useState(1);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [here, setHere] = useState<{ lat: number; lng: number } | null>(null);
  const [finding, setFinding] = useState(false);
  const useMyLocation = () => {
    setFinding(true);
    findLocation(
      (at) => { setHere(at); setFinding(false); },
      () => { setFinding(false); notify(note(false, 'Could not get your location; click the map instead')); },
    );
  };
  const at = here ?? picked;
  return (
    <Card title="Report someone sleeping out in the cold" className="report-card">
      <div className="alert danger small">If someone is unconscious, injured or in danger, call 112 first.</div>
      <div className="form">
        <div className="row">
          <button className="ghost small" disabled={finding} onClick={useMyLocation}>{finding ? 'Finding you…' : '📍 Use my location'}</button>
          <span className="muted small">{at ? `Location set (${at.lat.toFixed(4)}, ${at.lng.toFixed(4)})` : 'or click the map'}</span>
        </div>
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
