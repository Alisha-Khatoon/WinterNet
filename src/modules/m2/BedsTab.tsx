// M2 · Shelter › Beds: free beds, warm water, toilets; and who is being
// brought in tonight.
import { useState } from 'react';
import { client, isMine, run, timeIST } from '../../shell/data';
import type { Shelter, ViewProps } from '../../shell/data';
import { AdoptDemo, Card, Empty, Pill } from '../../shell/ui';

export function BedsTab({ userId, snap, notify }: ViewProps) {
  const all = snap.shelters.filter((s) => isMine(s, userId));
  const mine = all.filter((s) => !s.closed);
  const ids = new Set(mine.map((s) => s.id));
  const coming = snap.reports.filter((r) => r.status === 'HELD' && r.shelterId && ids.has(r.shelterId));
  return (
    <>
      <Card title="Beds tonight">
        {mine.length === 0 && all.length > 0 && <Empty>Your shelter is closed. Reopen it in the Needs tab.</Empty>}
        {all.length === 0 && (
          <Empty>
            You haven't registered a shelter yet. <AdoptDemo kind="SHELTERS" notify={notify} />
          </Empty>
        )}
        {mine.map((s) => <BedsEditor key={s.id} s={s} notify={notify} />)}
      </Card>
      <Card title="People being brought in">
        {coming.length === 0 ? (
          <Empty>No rescues heading to you right now.</Empty>
        ) : (
          coming.map((r) => (
            <div key={r.id} className="run">
              <div className="grow">
                <strong>{r.bedsHeld} people</strong> with {r.rescuerName}
                <div className="muted small">Beds held until {timeIST(r.holdExpiresAt)}</div>
              </div>
              {r.medical && <Pill status="medical">hypothermia warning</Pill>}
            </div>
          ))
        )}
      </Card>
    </>
  );
}

function BedsEditor({ s, notify }: { s: Shelter; notify: ViewProps['notify'] }) {
  const [total, setTotal] = useState(s.bedsTotal ?? 0);
  const [free, setFree] = useState(s.bedsFree ?? 0);
  const [warm, setWarm] = useState(s.warmWater ?? true);
  const [toilet, setToilet] = useState(s.toiletOk ?? true);
  const [busy, setBusy] = useState(false);
  const save = async (bedsFree = free) => {
    setBusy(true);
    notify(await run(client.mutations.setBeds({ shelterId: s.id, bedsFree, bedsTotal: total, warmWater: warm, toiletOk: toilet })));
    setBusy(false);
  };
  return (
    <div className="sub-card">
      <strong>{s.name}</strong> <span className="muted small">now {s.bedsFree ?? 0} of {s.bedsTotal ?? 0} free</span>
      <div className="row">
        <button className="ghost" disabled={busy || free <= 0} onClick={() => { setFree(free - 1); void save(free - 1); }}>− 1</button>
        <span className="big-number" aria-label="Free beds">{free}</span>
        <button className="ghost" disabled={busy || free >= total} onClick={() => { setFree(free + 1); void save(free + 1); }}>+ 1</button>
        <span className="small">free of</span>
        <input type="number" min={0} value={total} aria-label="Total beds" onChange={(e) => setTotal(Number(e.target.value))} />
      </div>
      <div className="row">
        <label className="check"><input type="checkbox" checked={warm} onChange={(e) => setWarm(e.target.checked)} /> Warm water</label>
        <label className="check"><input type="checkbox" checked={toilet} onChange={(e) => setToilet(e.target.checked)} /> Toilets working</label>
        <button className="small" disabled={busy} onClick={() => save()}>Save</button>
      </div>
    </div>
  );
}
