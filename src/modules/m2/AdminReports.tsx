// M2 · Admin › Verify: every street report and where it stands.
import { nameOf, newest, timeIST } from '../../shell/data';
import type { ViewProps } from '../../shell/data';
import { Card, Empty, Pill } from '../../shell/ui';

export function AdminReports({ snap }: ViewProps) {
  const live = snap.reports.filter((r) => r.status !== 'EXPIRED' && r.status !== 'RESOLVED').sort(newest);
  return (
    <Card title="Street reports tonight">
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
        </div>
      ))}
    </Card>
  );
}
