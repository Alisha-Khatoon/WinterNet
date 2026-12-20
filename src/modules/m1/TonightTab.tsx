// M1 · Volunteer › Tonight: suggested runs in fair, cold-first order (the
// order and its reasons come from M3's shared/priority.ts).
import { useEffect, useMemo, useRef, useState } from 'react';
import { categoryLabel, suggestRuns } from '../../../shared/domain';
import type { LatLng, NeedRow, ShelterRow } from '../../../shared/domain';
import { priorityOf } from '../../../shared/priority';
import { client, note, run, timeIST } from '../../shell/data';
import type { ViewProps } from '../../shell/data';
import { findLocation } from '../../shell/location';
import { Card, Empty, Reasons } from '../../shell/ui';

export function TonightTab({ snap, notify, onUserLocate }: ViewProps & { onUserLocate?: (at: { lat: number; lng: number } | null) => void }) {
  const [here, setHere] = useState<LatLng | undefined>();
  const [finding, setFinding] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [qty, setQty] = useState<Record<string, number>>({});
  const cancelLocate = useRef<(() => void) | null>(null);

  useEffect(() => () => cancelLocate.current?.(), []);

  const suggestions = useMemo(() => {
    // Closed collection points take no new runs.
    const runs = suggestRuns(snap.points.filter((p) => !p.closed), snap.shelters as ShelterRow[], snap.stock, snap.needs as NeedRow[], here, 10, (n, s) =>
      priorityOf({ openQty: n.openQty, urgentBy: n.urgentBy, minTempTonight: s.minTempTonight, lastDeliveredAt: s.lastDeliveredAt }),
    );
    return here ? [...runs].sort((a, b) => a.tripKm - b.tripKm) : runs;
  }, [snap, here]);

  async function claim(pointId: string, needId: string, quantity: number, key: string) {
    setBusy(key);
    notify(await run(client.mutations.claimPickup({ pointId, needId, quantity })));
    setBusy(null);
  }

  return (
    <Card
      title="Runs that need a volunteer"
      actions={
        <button
          className="ghost small"
          disabled={finding}
          onClick={() => {
            if (here) {
              setHere(undefined);
              onUserLocate?.(null);
              return;
            }
            cancelLocate.current?.();
            setFinding(true);
            cancelLocate.current = findLocation(
              (at) => { setHere(at); onUserLocate?.(at); setFinding(false); },
              () => { setFinding(false); notify(note(false, 'Could not get your location')); },
            );
          }}
        >
          {finding ? 'Finding you…' : here ? '📍 Using your location (off)' : '📍 Nearest to me'}
        </button>
      }
    >
      <p className="muted small">Coldest and longest-waiting first. The chips say why. Each run is one pickup and one drop-off.</p>
      {suggestions.length === 0 && <Empty>Nothing to pick up right now.</Empty>}
      {suggestions.map((s) => {
        const key = `${s.pointId}|${s.needId}`;
        const q = qty[key] ?? s.quantity;
        return (
          <div key={key} className="run">
            <div className="grow">
              <strong>{s.quantity} {categoryLabel(s.category)}</strong>
              <div>{s.pointName} → {s.shelterName}</div>
              <div className="muted small">
                {s.tripKm} km{s.urgentBy ? ` · needed by ${timeIST(s.urgentBy)}` : ''}
              </div>
              <Reasons reasons={s.reasons} />
            </div>
            <div className="actions">
              <input type="number" min={1} max={s.quantity} value={q} aria-label="Quantity" onChange={(e) => setQty({ ...qty, [key]: Number(e.target.value) })} />
              <button disabled={busy === key || q < 1} onClick={() => claim(s.pointId, s.needId, q, key)}>
                {busy === key ? 'Claiming…' : 'Claim'}
              </button>
            </div>
          </div>
        );
      })}
    </Card>
  );
}
