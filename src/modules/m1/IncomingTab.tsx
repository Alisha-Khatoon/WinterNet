// M1 · Shelter › Incoming: drop codes for runs on the way, and confirming
// drop-offs that happened while nobody with the app was at the gate.
import { useState } from 'react';
import { categoryLabel } from '../../../shared/domain';
import { client, isMine, run } from '../../shell/data';
import type { Pickup, ViewProps } from '../../shell/data';
import { Card, Empty } from '../../shell/ui';
import { CodeList, useHandoverCodes } from './HandoversTab';

export function IncomingRunsCard({ userId, snap, notify }: ViewProps) {
  const codes = useHandoverCodes(snap);
  const mineIds = new Set(snap.shelters.filter((s) => isMine(s, userId)).map((s) => s.id));
  const unconfirmed = snap.pickups.filter((p) => p.status === 'DELIVERED_UNCONFIRMED' && mineIds.has(p.shelterId));
  return (
    <>
      <Card title="Supplies on the way">
        <p className="muted small">When the volunteer arrives, read out the code and tell them how many items you accept.</p>
        <CodeList codes={codes} kind="DROP" />
      </Card>
      <Card title="Dropped off, waiting for your confirmation">
        {unconfirmed.length === 0 ? <Empty>Nothing to confirm.</Empty> : unconfirmed.map((p) => <Confirm key={p.id} p={p} notify={notify} />)}
      </Card>
    </>
  );
}

function Confirm({ p, notify }: { p: Pickup; notify: ViewProps['notify'] }) {
  const [accepted, setAccepted] = useState(p.quantity);
  const [rejected, setRejected] = useState(0);
  const [busy, setBusy] = useState(false);
  return (
    <div className="run">
      <div className="grow">
        <strong>{p.quantity} {categoryLabel(p.category)}</strong> from {p.volunteerName}
        <div className="row">
          <span className="small">Accepted</span>
          <input type="number" min={0} max={p.quantity} value={accepted} onChange={(e) => setAccepted(Number(e.target.value))} />
          <span className="small">Rejected</span>
          <input type="number" min={0} max={p.quantity} value={rejected} onChange={(e) => setRejected(Number(e.target.value))} />
          <button
            disabled={busy}
            onClick={async () => {
              setBusy(true);
              notify(await run(client.mutations.confirmReceipt({ pickupId: p.id, acceptedQty: accepted, rejectedQty: rejected })));
              setBusy(false);
            }}
          >
            Confirm received
          </button>
        </div>
      </div>
    </div>
  );
}
