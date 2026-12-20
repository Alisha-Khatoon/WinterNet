// M2 · Anyone signed in: ask for a rescue for people sleeping out in the cold.
import { useEffect, useState } from 'react';
import { client, run } from '../../shell/data';
import type { ViewProps } from '../../shell/data';
import { reversePlace } from '../../shell/location';
import { Stepper } from '../../shell/look';
import { Card } from '../../shell/ui';

/** The report has one location: `picked`, the pin on the map, set by the search, GPS or a tap. */
export function ReportForm({ notify, picked: at, onDone }: ViewProps & { onDone: () => void }) {
  const [count, setCount] = useState(1);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [place, setPlace] = useState<{ key: string; name: string } | null>(null);
  const atKey = at ? `${at.lat.toFixed(4)},${at.lng.toFixed(4)}` : '';
  useEffect(() => {
    if (!at) return;
    let live = true;
    void reversePlace(at.lat, at.lng).then((name) => {
      if (live && name) setPlace({ key: atKey, name });
    });
    return () => { live = false; };
  }, [at, atKey]);

  async function send() {
    if (!at) return;
    setBusy(true);
    const r = await run(client.mutations.reportStreet({ lat: at.lat, lng: at.lng, headCount: count, note: text }));
    notify(r);
    setBusy(false);
    if (r.ok) onDone();
  }

  return (
    <Card>
      <div className="form">
        <h1>Request a rescue</h1>
        <div className={at ? '' : 'muted'} aria-live="polite">{at ? (place?.key === atKey ? place.name : 'Pin placed') : 'Where are they? Tap the map.'}</div>
        <div className="row">
          <span className="fill">People sleeping out</span>
          <Stepper label="People sleeping out" min={1} max={50} value={count} onChange={setCount} disabled={busy} />
        </div>
        <textarea rows={3} aria-label="Landmark" placeholder="Landmark, e.g. under the flyover near gate 2" maxLength={200} value={text} onChange={(e) => setText(e.target.value)} />
        <button className="big" disabled={busy || !at} onClick={send}>{busy ? 'Sending…' : 'Send request'}</button>
        <button className="soft" onClick={onDone}>Cancel</button>
        <p className="small muted center">Don’t add names or photos. Someone in danger? <a className="warn-text" href="tel:112">Call 112</a></p>
      </div>
    </Card>
  );
}
