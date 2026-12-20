// M4 · Public: what was actually delivered in the last 7 days. Only
// deliveries confirmed with a handover code count. No personal data.
import { useEffect, useState } from 'react';
import { categoryLabel } from '../../../shared/domain';
import { client } from '../../shell/data';
import type { Schema } from '../../../amplify/data/resource';
import { Count } from '../../shell/look';
import { More } from '../../shell/ui';

type Impact = NonNullable<Schema['ImpactSummary']['type']>;
type Row = { label: string; count: number };
const rows = (list: (Row | null | undefined)[] | null | undefined) => (list ?? []).filter((r): r is Row => !!r);

const max = (list: Row[]) => Math.max(1, ...list.map((r) => r.count));

function Bars({ title, list, label = (s: string) => s }: { title: string; list: Row[]; label?: (s: string) => string }) {
  if (list.length === 0) return null;
  return (
    <div className="bars">
      <strong>{title}</strong>
      {list.slice(0, 6).map((r) => (
        <div key={r.label} className="bar-row">
          <span>{label(r.label)}</span>
          <span className="bar"><span style={{ width: `${(r.count / max(list)) * 100}%` }} /></span>
          <span>{r.count}</span>
        </div>
      ))}
    </div>
  );
}

export function ImpactLedger({ authMode }: { authMode: 'apiKey' | 'userPool' }) {
  const [data, setData] = useState<Impact | null>(null);
  useEffect(() => {
    void client.queries.publicImpact({ authMode }).then((r) => {
      if (r.data) setData(r.data);
    });
  }, [authMode]);

  if (!data) return null;
  const byArea = rows(data.byArea);
  const byItem = rows(data.byItem);
  const byPoint = rows(data.byPoint);
  return (
    <>
      <h2>This week</h2>
      <span><span className="number" style={{ color: 'var(--green)' }}><Count value={data.confirmedItems} /></span> {data.confirmedItems === 1 ? 'item' : 'items'} delivered</span>
      <span><span className="number" style={{ color: 'var(--blue)' }}><Count value={data.confirmedRuns} /></span> {data.confirmedRuns === 1 ? 'delivery run' : 'delivery runs'}</span>
      <span><span className="number" style={{ color: '#a85b00' }}><Count value={data.rejectedItems} /></span> {data.rejectedItems === 1 ? 'item' : 'items'} declined</span>
      {byArea.length + byItem.length + byPoint.length > 0 && (
        <More label="Where it went">
          <div className="bars-grid">
            <Bars title="Area" list={byArea} />
            <Bars title="Item" list={byItem} label={categoryLabel} />
            <Bars title="Collection point" list={byPoint} />
          </div>
        </More>
      )}
    </>
  );
}
