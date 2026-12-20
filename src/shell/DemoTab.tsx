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
        Puts back the demo collection points, shelters (one waiting for verification), stock, needs, beds and two street reports. Runs between demo places
        are archived. Real places, runs and reports are not touched.
      </p>
      <button
        disabled={busy}
        onClick={async () => {
          if (!window.confirm('Reset the demo data? Demo stock, needs, beds and runs go back to the start. Real data is not touched.')) return;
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
