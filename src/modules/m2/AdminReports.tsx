// M2 · Admin › Verify: every street report and where it stands.
import { useState } from 'react';
import { client, nameOf, newest, run, timeIST } from '../../shell/data';
import type { ViewProps } from '../../shell/data';
import { Card, Empty, Pill } from '../../shell/ui';

export function AdminReports({ snap, notify }: ViewProps) {
  const [busy, setBusy] = useState<string | null>(null);
  const live = snap.reports.filter((r) => r.status !== 'EXPIRED' && r.status !== 'RESOLVED').sort(newest);
  return (
    <Card title="Street reports">
      {live.length === 0 && <Empty>No live reports.</Empty>}
      {live.map((r) => (
        <div key={r.id} className="run">
          <div className="grow">
            <strong>{r.headCount}</strong> · {r.note}
            <div className="muted small">
              {timeIST(r.createdAt)}
              {r.shelterId ? ` · ${r.bedsHeld} beds at ${nameOf(snap.shelters, r.shelterId)} by ${r.rescuerName}` : ''}
            </div>
          </div>
          <Pill status={r.status} />
          {r.medical && <Pill status="medical">medical</Pill>}
          <button
            className="small ghost"
            disabled={busy === r.id}
            onClick={async () => {
              const ask =
                r.status === 'HELD'
                  ? `Close this report? The ${r.bedsHeld} held beds go back to the shelter.`
                  : 'Close this report? Use this for a false report or one that is dealt with.';
              if (!window.confirm(ask)) return;
              setBusy(r.id);
              notify(await run(client.mutations.updateRescue({ reportId: r.id, action: 'RESOLVE' })));
              setBusy(null);
            }}
          >
            Close
          </button>
        </div>
      ))}
    </Card>
  );
}
