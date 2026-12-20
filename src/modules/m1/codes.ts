// M1 · The 4-digit codes this person reads out to volunteers, for the
// collection point (PICKUP) and the shelter (DROP).
import { useEffect, useState } from 'react';
import { client } from '../../shell/data';
import type { Schema } from '../../../amplify/data/resource';

export type Code = NonNullable<Schema['HandoverCode']['type']>;

/** Loads my codes and reloads whenever anything changes. */
export function useHandoverCodes(snapVersion: unknown) {
  const [codes, setCodes] = useState<Code[]>([]);
  useEffect(() => {
    void client.queries.myHandoverCodes().then((r) => setCodes(((r.data ?? []) as (Code | null)[]).filter((c): c is Code => !!c)));
  }, [snapVersion]);
  return codes;
}
