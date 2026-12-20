// M1 · Volunteer › Tonight: suggested runs. By default the most urgent first
// (cold-first order from M3's shared/priority.ts, with a small penalty for
// long trips); "Nearest to me" switches to plain distance order.
import { useEffect, useMemo, useRef, useState } from 'react';
import { categoryLabel, suggestRuns } from '../../../shared/domain';
import type { LatLng, NeedRow, RunSuggestion, ShelterRow } from '../../../shared/domain';
import { priorityOf } from '../../../shared/priority';
import { client, note, run, timeIST } from '../../shell/data';
import type { ViewProps } from '../../shell/data';
import { findLocation, roughWarning } from '../../shell/location';
import { Card, Empty, Reasons } from '../../shell/ui';

const SHOWN = 10;
/** Score points lost per km of trip, capped, so a far run can still win on urgency. */
const KM_PENALTY = 0.5;
const MAX_PENALTY = 10;

/** Urgency minus a little for distance: the plan ranks by cold, wait, quantity and distance. */
function urgentOrder(list: RunSuggestion[]): RunSuggestion[] {
  const eff = (s: RunSuggestion) => s.score - Math.min(s.tripKm * KM_PENALTY, MAX_PENALTY);
  return [...list].sort((a, b) => eff(b) - eff(a));
}

function nearestOrder(list: RunSuggestion[]): RunSuggestion[] {
  return [...list].sort((a, b) => a.tripKm - b.tripKm);
}

export function TonightTab({ snap, notify, onUserLocate }: ViewProps & { onUserLocate?: (at: { lat: number; lng: number } | null) => void }) {
  // "Nearest to me" is on while we have your location.
  const [here, setHere] = useState<LatLng | undefined>();
  const [finding, setFinding] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [qty, setQty] = useState<Record<string, number>>({});
  const cancelLocate = useRef<(() => void) | null>(null);

  useEffect(() => () => cancelLocate.current?.(), []);

  const suggestions = useMemo(() => {
    // Ask for more than we show, then order, so the sort can pull in runs
    // that would otherwise be cut off at 10. Closed collection points take no new runs.
    const all = suggestRuns(
      snap.points.filter((p) => !p.closed),
      snap.shelters as ShelterRow[],
      snap.stock,
      snap.needs as NeedRow[],
      here,
      50,
      (n, s) => priorityOf({ openQty: n.openQty, urgentBy: n.urgentBy, minTempTonight: s.minTempTonight, lastDeliveredAt: s.lastDeliveredAt }),
    );
    return (here ? nearestOrder(all) : urgentOrder(all)).slice(0, SHOWN);
  }, [snap, here]);

  function toggleNearest() {
    if (here) {
      setHere(undefined);
      onUserLocate?.(null);
      return;
    }
    cancelLocate.current?.();
    setFinding(true);
    cancelLocate.current = findLocation(
      (at, accuracyM) => {
        setHere(at);
        onUserLocate?.(at);
        setFinding(false);
        const rough = roughWarning(accuracyM);
        if (rough) notify(note(false, `${rough.replace('Click the map to set the exact spot.', 'Distances may be wrong; turn on location (Wi-Fi) or try on your phone.')}`));
      },
      () => {
        setFinding(false);
        notify(note(false, 'Could not get your location. Check the browser’s location permission.'));
      },
    );
  }

  async function claim(pointId: string, needId: string, quantity: number, key: string) {
    setBusy(key);
    notify(await run(client.mutations.claimPickup({ pointId, needId, quantity })));
    setBusy(null);
  }

  return (
    <Card
      title="Runs that need a volunteer"
      actions={
        <label className="switch small">
          <input type="checkbox" checked={!!here} disabled={finding} onChange={toggleNearest} />
          {finding ? 'Finding you…' : '📍 Nearest to me'}
        </label>
      }
    >
      <p className="muted small">
        {here
          ? 'Shortest trip first: from you to the collection point, then to the shelter.'
          : 'Most urgent first: coldest nights and longest waits, then shorter trips. The chips say why.'}{' '}
        Each run is one pickup and one drop-off.
      </p>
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
                {s.tripKm} km {here ? 'from you' : 'trip'}
                {s.urgentBy ? ` · needed by ${timeIST(s.urgentBy)}` : ''}
              </div>
              <Reasons reasons={s.reasons} />
            </div>
            <div className="actions">
              <input
                type="number"
                min={1}
                max={s.quantity}
                value={q}
                aria-label="Quantity"
                onChange={(e) => setQty({ ...qty, [key]: Number(e.target.value) })}
              />
              <button disabled={busy === key || q < 1 || q > s.quantity} onClick={() => claim(s.pointId, s.needId, q, key)}>
                {busy === key ? 'Claiming…' : 'Claim'}
              </button>
            </div>
          </div>
        );
      })}
    </Card>
  );
}
