// M4 · Public: what was actually delivered in the last 7 days. Only
// deliveries confirmed with a handover code count. No personal data.
import { useEffect, useState } from 'react';
import { categoryLabel } from '../../../shared/domain';
import { client } from '../../shell/data';
import type { Schema } from '../../../amplify/data/resource';

type Impact = NonNullable<Schema['ImpactSummary']['type']>;
type Row = { label: string; count: number };
const rows = (list: (Row | null | undefined)[] | null | undefined) => (list ?? []).filter((r): r is Row => !!r);

const max = (list: Row[]) => Math.max(1, ...list.map((r) => r.count));

function Bars({ title, list, label = (s: string) => s }: { title: string; list: Row[]; label?: (s: string) => string }) {
  if (list.length === 0) return null;
  return (
    <div className="bars">
      <h3>{title}</h3>
      {list.slice(0, 6).map((r) => (
        <div key={r.label} className="bar-row">
          <span className="bar-label">{label(r.label)}</span>
          <span className="bar"><span style={{ width: `${(r.count / max(list)) * 100}%` }} /></span>
          <span className="num">{r.count}</span>
        </div>
      ))}
    </div>
  );
}

export function ImpactLedger({ authMode, refreshKey }: { authMode: 'apiKey' | 'userPool'; refreshKey?: unknown }) {
  const [data, setData] = useState<Impact | null>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    void client.queries.publicImpact({ authMode }).then((r) => {
      if (r.data) setData(r.data);
      else setError(r.errors?.[0]?.message ?? 'Could not load');
    });
  }, [authMode, refreshKey]);

  if (!data) return <div className="card"><h2>Delivered this week</h2><div className="muted small">{error || 'Loading…'}</div></div>;
  const byArea = rows(data.byArea);
  const byItem = rows(data.byItem);
  const byPoint = rows(data.byPoint);
  const hasBars = byArea.length > 0 || byItem.length > 0 || byPoint.length > 0;
  return (
    <div className="card">
      <h2>Delivered this week</h2>
      <p className="muted small">Counted when confirmed by the shelter. No names, no exact locations.</p>
      <div className="stats">
        <div><b>{data.confirmedItems}</b><span>items received</span></div>
        <div><b>{data.confirmedRuns}</b><span>runs completed</span></div>
        <div><b>{data.rejectedItems}</b><span>items rejected for quality</span></div>
      </div>
      {hasBars && (
        <div className="bars-grid">
          <Bars title="By area" list={byArea} />
          <Bars title="By item" list={byItem} label={categoryLabel} />
          <Bars title="By collection point" list={byPoint} />
        </div>
      )}
    </div>
  );
}
