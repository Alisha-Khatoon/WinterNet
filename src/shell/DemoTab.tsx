// Coordinator › Demo: reset the demo data before a presentation.
import { useState } from 'react';
import { client, run } from './data';
import type { ViewProps } from './data';
import { Card } from './ui';

export function DemoTab({ notify }: ViewProps) {
  const [busy, setBusy] = useState(false);
  return (
    <Card title="Demo data">
      <p className="muted small">
        Loads 4 collection points, 5 shelters (one waiting for verification), stock, needs, beds and two street reports. Earlier demo runs are archived; real data is not touched.
      </p>
      <button
        disabled={busy}
        onClick={async () => {
          setBusy(true);
          notify(await run(client.mutations.seedDemo()));
          setBusy(false);
        }}
      >
        {busy ? 'Loading…' : 'Load / reset demo data'}
      </button>
    </Card>
  );
}
