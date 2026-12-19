// M1 · Collection point › Handovers and Shelter › Incoming:
// the 4-digit codes this person reads out to volunteers.
import { useEffect, useState } from 'react';
import { categoryLabel } from '../../../shared/domain';
import { client } from '../../shell/data';
import type { Schema } from '../../../amplify/data/resource';
import type { ViewProps } from '../../shell/data';
import { Card, Empty, Pill } from '../../shell/ui';

type Code = NonNullable<Schema['HandoverCode']['type']>;

/** Loads my codes and reloads whenever anything changes. */
export function useHandoverCodes(snapVersion: unknown) {
  const [codes, setCodes] = useState<Code[]>([]);
  useEffect(() => {
    void client.queries.myHandoverCodes().then((r) => setCodes(((r.data ?? []) as (Code | null)[]).filter((c): c is Code => !!c)));
  }, [snapVersion]);
  return codes;
}

export function CodeList({ codes, kind }: { codes: Code[]; kind: 'PICKUP' | 'DROP' }) {
  const list = codes.filter((c) => c.kind === kind);
  if (!list.length) return <Empty>{kind === 'PICKUP' ? 'No volunteer is coming to collect right now.' : 'No run is on its way to you right now.'}</Empty>;
  return (
    <>
      {list.map((c) => (
        <div key={`${c.pickupId}-${kind}`} className="run">
          <div className="grow">
            <strong>{c.volunteerName}</strong> · {c.quantity} {categoryLabel(c.category)}
            <div className="muted small">{c.placeName} · <Pill status={c.status} /></div>
          </div>
          <div className="code-badge" aria-label={`${kind === 'PICKUP' ? 'Pickup' : 'Drop'} code`}>{c.code}</div>
        </div>
      ))}
    </>
  );
}

export function HandoversTab({ snap }: ViewProps) {
  const codes = useHandoverCodes(snap);
  return (
    <Card title="Volunteers coming to collect">
      <p className="muted small">Hand over the items, then read out the code. The pickup counts only when the volunteer enters it.</p>
      <CodeList codes={codes} kind="PICKUP" />
    </Card>
  );
}
