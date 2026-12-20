// M2 · Shelter: free beds, one tap up or down; warm water and toilets below.
import { useState } from 'react';
import { client, run } from '../../shell/data';
import type { Shelter, ViewProps } from '../../shell/data';
import { Stepper } from '../../shell/look';
import { Card, More } from '../../shell/ui';

export function BedsCard({ s, notify, reload }: { s: Shelter } & Pick<ViewProps, 'notify' | 'reload'>) {
  // What was just tapped, until the saved number is back. Rescuers hold beds
  // meanwhile, so the number always starts from what is saved.
  const [tapped, setTapped] = useState<number | null>(null);
  const free = tapped ?? s.bedsFree ?? 0;
  const [total, setTotal] = useState(s.bedsTotal ?? 0);
  const [warm, setWarm] = useState(s.warmWater ?? true);
  const [toilet, setToilet] = useState(s.toiletOk ?? true);
  const [busy, setBusy] = useState(false);

  const save = async (bedsFree: number, more = { bedsTotal: s.bedsTotal ?? 0, warmWater: s.warmWater ?? true, toiletOk: s.toiletOk ?? true }) => {
    setBusy(true);
    setTapped(bedsFree);
    const r = await run(client.mutations.setBeds({ shelterId: s.id, bedsFree, ...more }));
    if (r.ok) await reload();
    notify(r);
    setTapped(null);
    setBusy(false);
  };

  return (
    <Card
      title="Free beds"
      className="sky"
      actions={
        <div className="bed-count">
          <button aria-label="One bed less" disabled={busy || free <= 0} onClick={() => save(free - 1)}>−</button>
          <span className="number" aria-live="polite"><span key={free} className="pop">{free}</span><span className="of">of {s.bedsTotal ?? 0}</span></span>
          <button aria-label="One bed more" disabled={busy || free >= (s.bedsTotal ?? 0)} onClick={() => save(free + 1)}>+</button>
        </div>
      }
    >
      <More>
        <div className="form">
          <div className="row"><span className="fill">Beds in total</span><Stepper label="Beds in total" value={total} onChange={setTotal} disabled={busy} /></div>
          <div className="row">
            <label className="check"><input type="checkbox" checked={warm} onChange={(e) => setWarm(e.target.checked)} />Warm water</label>
            <label className="check"><input type="checkbox" checked={toilet} onChange={(e) => setToilet(e.target.checked)} />Toilets work</label>
            <button className="soft" disabled={busy} onClick={() => save(Math.min(free, total), { bedsTotal: total, warmWater: warm, toiletOk: toilet })}>Save</button>
          </div>
        </div>
      </More>
    </Card>
  );
}
